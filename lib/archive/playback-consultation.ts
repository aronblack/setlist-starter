import 'server-only'
import { createArchiveClient, validateArchiveIdentifier } from './client'
import { descriptiveTrackIdentity } from './item-service'
import { buildArchivePlaybackUrl, normalizeArchiveRecording } from './normalize'
import type { ArchiveMetadataResponse } from './types'

export interface ConsultationIdentity {
  recordingId: string
  trackId: string
}

const metadataCache = new Map<string, { expires: number; metadata: ArchiveMetadataResponse }>()
type MetadataRequest = { controller: AbortController; waiters: number; promise: Promise<ArchiveMetadataResponse> }
const metadataRequests = new Map<string, MetadataRequest>()
const metadataCacheLifetimeMs = 10_000
const metadataCacheCapacity = 4

function diagnose(stage: string, detail: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV === 'development') console.debug('[archive playback]', { stage, ...detail })
}

function parseAccessBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string' && ['true', 'false'].includes(value.trim().toLowerCase())) {
    return value.trim().toLowerCase() === 'true'
  }
  return null
}

function hasConsistentAccessEvidence(metadata: Record<string, unknown>, collectionStreamOnly: boolean): boolean {
  const booleanGroups = [
    ['private'],
    ['restricted', 'access-restricted', 'access-restricted-item'],
    ['stream_only', 'stream-only'],
    ['downloadable']
  ]
  const flags = booleanGroups.map(keys => {
    const values = keys.filter(key => key in metadata).map(key => parseAccessBoolean(metadata[key]))
    return values.includes(null) || (values.includes(true) && values.includes(false)) ? null : values[0]
  })
  if (flags.includes(null) || (flags[2] === true && flags[3] === true)) return false

  const aliases: Record<string, string> = {
    public: 'public', open: 'public', stream_only: 'stream_only', downloadable: 'downloadable',
    private: 'private', restricted: 'restricted', access_restricted: 'restricted',
    missing: 'missing', not_found: 'missing', unavailable: 'unavailable', ambiguous: 'ambiguous'
  }
  const statuses = ['access', 'access_status', 'access-status'].filter(key => key in metadata).map(key => {
    const value = metadata[key]
    return typeof value === 'string' ? aliases[value.trim().toLowerCase().replace(/[ -]/g, '_')] : undefined
  })
  if (statuses.some(status => !status) || new Set(statuses).size > 1) return false
  const status = statuses[0]
  if ((status === 'stream_only' && flags[3] === true) || (status === 'downloadable' && flags[2] === true)) return false
  if (collectionStreamOnly &&
    (flags[2] === false || flags[3] === true || status === 'downloadable')) return false
  return !(['private', 'restricted', 'stream_only', 'downloadable'] as const)
    .some((value, index) => status === value && flags[index] === false)
}

async function getRecentMetadata(identifier: string, signal?: AbortSignal): Promise<ArchiveMetadataResponse> {
  if (signal?.aborted) {
    diagnose('metadata_cancelled', { phase: 'before_lookup' })
    throw new Error('Metadata request cancelled')
  }
  const cached = metadataCache.get(identifier)
  if (cached && Date.now() < cached.expires) {
    diagnose('metadata_cache', { outcome: 'hit' })
    return cached.metadata
  }
  diagnose('metadata_cache', { outcome: cached ? 'expired' : 'miss' })
  metadataCache.delete(identifier)
  let request = metadataRequests.get(identifier)
  if (!request) {
    if (metadataRequests.size >= metadataCacheCapacity) {
      diagnose('metadata_fetch', { outcome: 'capacity_exceeded' })
      throw new Error('Too many metadata requests')
    }
    diagnose('metadata_fetch', { outcome: 'started' })
    const expires = Date.now() + metadataCacheLifetimeMs
    const controller = new AbortController()
    const current: MetadataRequest = {
        controller,
        waiters: 0,
        promise: Promise.resolve({ 
            metadata: {} 
        })
    }
    current.promise = (async () => {
      let rejectAbort: (() => void) | undefined
      const interrupted = new Promise<never>((_resolve, reject) => {
        rejectAbort = () => reject(new Error('Metadata request cancelled or timed out'))
        controller.signal.addEventListener('abort', rejectAbort, { once: true })
      })
      const timeout = setTimeout(() => controller.abort(), metadataCacheLifetimeMs)
      try {
        const metadata = await Promise.race([createArchiveClient().getMetadata(identifier, controller.signal), interrupted])
        if (controller.signal.aborted || metadataRequests.get(identifier) !== current || Date.now() >= expires) {
          diagnose('metadata_fetch', { outcome: 'cancelled_or_superseded' })
          throw new Error('Superseded metadata request')
        }
        if (!metadataCache.has(identifier) && metadataCache.size >= metadataCacheCapacity) {
          const oldest = metadataCache.keys().next().value
          if (oldest !== undefined) metadataCache.delete(oldest)
        }
        metadataCache.set(identifier, { expires, metadata })
        diagnose('metadata_fetch', { outcome: 'success', fileCount: Array.isArray(metadata.files) ? metadata.files.length : null })
        return metadata
      } catch (error) {
        diagnose('metadata_fetch', { outcome: controller.signal.aborted ? 'aborted_or_timed_out' : 'failed' })
        throw error
      } finally {
        clearTimeout(timeout)
        if (rejectAbort) controller.signal.removeEventListener('abort', rejectAbort)
        if (metadataRequests.get(identifier) === current) metadataRequests.delete(identifier)
      }
    })()
    metadataRequests.set(identifier, current)
    request = current
  } else {
    diagnose('metadata_fetch', { outcome: 'joined_in_flight' })
  }
  request.waiters += 1
  let rejectAbort: (() => void) | undefined
  const interrupted = new Promise<never>((_resolve, reject) => {
    rejectAbort = () => reject(new Error('Metadata request cancelled'))
    signal?.addEventListener('abort', rejectAbort, { once: true })
    if (signal?.aborted) rejectAbort()
  })
  try {
    const metadata = await Promise.race([request.promise, interrupted])
    if (signal?.aborted) throw new Error('Metadata request cancelled')
    return metadata
  } finally {
    if (rejectAbort) signal?.removeEventListener('abort', rejectAbort)
    request.waiters -= 1
    if (request.waiters === 0 && metadataRequests.get(identifier) === request) {
      metadataRequests.delete(identifier)
      request.controller.abort()
    }
  }
}

export function parseConsultationIdentity(value: unknown): ConsultationIdentity | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== 2 || typeof record.recordingId !== 'string' ||
    typeof record.trackId !== 'string' || !/^archive-sha256:[a-f0-9]{64}$/.test(record.trackId)) return null
  try {
    return { recordingId: validateArchiveIdentifier(record.recordingId), trackId: record.trackId }
  } catch {
    return null
  }
}

export async function resolveArchivePlayback(
  identity: ConsultationIdentity,
  options: {
    getMetadata?: (identifier: string, signal?: AbortSignal) => Promise<ArchiveMetadataResponse>
    signal?: AbortSignal
    throwOnFailure?: boolean
  } = {}
): Promise<{ url: string } | null> {
  const deny = (reason: string): null => {
    diagnose('authorization', { decision: 'deny', reason })
    return null
  }
  if (!parseConsultationIdentity(identity) || options.signal?.aborted) return deny('invalid identity or cancelled request')
  try {
    const getMetadata = options.getMetadata ?? getRecentMetadata
    const response = await getMetadata(identity.recordingId, options.signal)
    if (options.signal?.aborted || !response || !response.metadata || Array.isArray(response.metadata) ||
      response.metadata.identifier !== identity.recordingId || !Array.isArray(response.files) ||
      response.files.length === 0 || response.files.length > 500) return deny('invalid or mismatched metadata')

    const collection = response.metadata.collection
    if (!(typeof collection === 'string' ? [collection] : Array.isArray(collection) ? collection : [])
      .every(value => typeof value === 'string' && value.trim().length > 0) ||
      !(typeof collection === 'string' ? [collection] : Array.isArray(collection) ? collection : []).includes('GratefulDead')) return deny('invalid or unsupported collection')
    if (Object.keys(response).some(key => /private|restrict|access/i.test(key) && key !== 'metadata')) return deny('unrecognized item restriction evidence')
    if (Object.keys(response.metadata).some(key => /private|restrict|access/i.test(key) &&
      !['private', 'restricted', 'access-restricted', 'access-restricted-item', 'access', 'access_status', 'access-status'].includes(key))) return deny('unrecognized metadata restriction evidence')
    if ('is_dark' in response && response.is_dark !== false && response.is_dark !== 'false') return deny('item is dark or has invalid dark-item evidence')
    if ('is_dark' in response.metadata && response.metadata.is_dark !== false && response.metadata.is_dark !== 'false') return deny('metadata indicates a dark item or invalid evidence')
    const normalized = normalizeArchiveRecording(identity.recordingId, response)
    const consistentAccessEvidence = hasConsistentAccessEvidence(response.metadata, normalized.recording.collectionStreamOnly)
    diagnose('recording_access', {
      accessStatus: normalized.recording.accessStatus,
      accessRestrictedItem: normalized.recording.accessRestrictedItem,
      collectionStreamOnly: normalized.recording.collectionStreamOnly,
      accessEvidenceConsistent: consistentAccessEvidence
    })
    if (!consistentAccessEvidence) return deny('item access evidence is conflicting or malformed')
    const restrictedStreamOnly = normalized.recording.accessRestrictedItem === true &&
      normalized.recording.collectionStreamOnly && ['unknown', 'stream_only'].includes(normalized.recording.accessStatus)
    if (normalized.recording.accessRestrictedItem === true && !restrictedStreamOnly) return deny('item restriction flag is true')
    if (!['public', 'downloadable', 'stream_only', 'unknown'].includes(normalized.recording.accessStatus)) {
      return deny('item access status does not permit playback')
    }
    const files = response.files
    if (!files.every(file => file && typeof file === 'object' && !Array.isArray(file) &&
      typeof file.name === 'string' && file.name.length > 0 && file.name.length <= 255)) return deny('invalid file metadata')
    if (new Set(files.map(file => file.name)).size !== files.length) return deny('duplicate file names make lineage ambiguous')

    const matches = normalized.tracks.filter(track => descriptiveTrackIdentity(track.id) === identity.trackId)
    diagnose('track_identity', { matchCount: matches.length, normalizedTrackCount: normalized.tracks.length })
    if (matches.length !== 1) return deny('track identity is missing or ambiguous')
    const track = matches[0]
    const selected = files.filter(file => file.name === track.selectedFilename)
    diagnose('mp3_eligibility', { selectedFormat: track.selectedFormat, matchCount: selected.length })
    if (track.selectedFormat !== 'mp3' || selected.length !== 1 || typeof selected[0].name !== 'string' ||
      !/\.mp3$/i.test(selected[0].name)) return deny('no unambiguous MP3 source')
    const file = selected[0]
    if ('private' in file && parseAccessBoolean(file.private) !== false) return deny('MP3 is private or has invalid privacy evidence')
    if ('source' in file && file.source !== 'original' && file.source !== 'derivative') return deny('MP3 source metadata is invalid')
    if ('original' in file && (typeof file.original !== 'string' || !file.original.trim())) return deny('MP3 original reference is invalid')
    if (Object.keys(file).some(key => (/private|restrict|access/i.test(key) && key !== 'private') ||
      ['stream_only', 'stream-only', 'downloadable', 'is_dark'].includes(key))) return deny('file contains additional restriction evidence')
    const url = buildArchivePlaybackUrl(identity.recordingId, selected[0].name as string)
    diagnose('media_url_validation', { valid: Boolean(url) })
    if (options.signal?.aborted) return deny('request cancelled')
    if (url) diagnose('authorization', { decision: 'allow' })
    return url ? { url } : deny('MP3 filename cannot form a safe Archive URL')
  } catch {
    diagnose('authorization', { decision: 'deny', reason: 'metadata lookup or processing failed' })
    if (options.throwOnFailure) throw new Error('Playback consultation failed')
    return null
  }
}
