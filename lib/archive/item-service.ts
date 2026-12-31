import { createHash } from 'node:crypto'
import { ArchiveInputError, ArchiveResponseTooLargeError, ArchiveUpstreamError } from './errors'
import { createArchiveClient, validateArchiveIdentifier } from './client'
import { normalizeArchiveRecording } from './normalize'

export type ArchiveItemAvailability =
  | 'restricted'
  | 'unavailable'
  | 'ambiguous'
  | 'stream_only'
  | 'no_compatible_audio'
  | 'unverified'

export interface ArchiveItemRecording {
  identifier: string
  title?: string | null
  artist?: string | null
  date?: string | null
  venue?: string | null
  location?: string | null
  source?: string | null
  attribution?: string | null
  itemUrl: string | null
}

export interface ArchiveItemTrack {
  id?: string
  title: string | null
  discNumber: number | null
  trackNumber: number | null
  durationSeconds: number | null
  order: number
}

export interface ArchiveItemData {
  recording: ArchiveItemRecording
  availability: ArchiveItemAvailability
  tracks: ArchiveItemTrack[]
}

export interface ArchiveItemFailure {
  status: number
  code: string
  message: string
}

export type ArchiveItemResult =
  | ({ ok: true } & ArchiveItemData)
  | ({ ok: false } & ArchiveItemFailure)

function failure(status: number, code: string, message: string): ArchiveItemFailure {
  return { status, code, message }
}

function publicText(value: string | null): string | null {
  if (!value) return null

  let removed = false
  const words = value.split(/\s+/).map(word => {
    const markers = /\/\/|www\.|(?:blob|data|file|javascript|mailto|tel):/gi
    let match: RegExpExecArray | null
    while ((match = markers.exec(word)) !== null) {
      let start = match.index
      const nonhierarchical = /^(?:blob|data|file|javascript|mailto|tel):$/i.test(match[0])
      if (nonhierarchical && (markers.lastIndex === word.length || (start > 0 && /[a-z0-9+.-]/i.test(word[start - 1])))) continue
      let hierarchical = false
      if (match[0] === '//' && start > 0 && word[start - 1] === ':') {
        let schemeStart = start - 1
        while (schemeStart > 0 && /[a-z0-9+.-]/i.test(word[schemeStart - 1])) schemeStart -= 1
        if (/[a-z]/i.test(word[schemeStart] ?? '')) {
          start = schemeStart
          hierarchical = true
        }
      }
      removed = true
      if (word.slice(0, start).includes('@')) return ''
      if (!hierarchical && !nonhierarchical && start > 0 && /[a-z0-9.]/i.test(word[start - 1])) return ''
      while (start > 0 && /[([{<]/.test(word[start - 1])) start -= 1
      return word.slice(0, start)
    }
    return word
  })

  if (!removed) return /[\p{L}\p{N}]/u.test(value) ? value : null
  let result = words.join(' ').replace(/\(\s*\)|\[\s*\]|\{\s*\}|<\s*>/g, ' ').trim()
  let start = 0
  let end = result.length
  while (start < end && /[\s,;:|\-\])}>]/.test(result[start])) start += 1
  while (end > start && /[\s,;:|\-([{<]/.test(result[end - 1])) end -= 1
  result = result.slice(start, end).replace(/\s+/g, ' ')
  return /[\p{L}\p{N}]/u.test(result) ? result : null
}

function mapArchiveError(error: unknown): ArchiveItemFailure {
  if (error instanceof ArchiveUpstreamError) {
    if (error.status === 404) {
      return failure(404, 'not_found', 'The Archive item was not found')
    }
    if (error.code === 'timeout') {
      return failure(504, 'archive_timeout', 'The Archive request timed out')
    }
    if (
      error.code === 'rate_limited' ||
      error.code === 'network' ||
      (error.code === 'upstream_http' && error.status !== undefined && error.status >= 500)
    ) {
      return failure(503, 'archive_unavailable', 'The Archive service is temporarily unavailable')
    }
    return failure(502, 'invalid_archive_response', 'The Archive returned an invalid response')
  }

  if (error instanceof ArchiveResponseTooLargeError) {
    return failure(502, 'invalid_archive_response', 'The Archive returned an invalid response')
  }
  return failure(500, 'internal_error', 'Unable to process this request')
}

export function descriptiveTrackIdentity(id: string): string {
  return `archive-sha256:${createHash('sha256').update(id, 'utf8').digest('hex')}`
}

export async function getArchiveItem(identifier: string | null, options?: { includeTrackIds?: boolean; signal?: AbortSignal; requireMatchingIdentifier?: boolean }): Promise<ArchiveItemResult> {
  if (identifier === null) {
    return { ok: false, ...failure(400, 'missing_id', 'An Archive identifier is required') }
  }

  let safeIdentifier: string
  try {
    safeIdentifier = validateArchiveIdentifier(identifier)
  } catch (error) {
    if (error instanceof ArchiveInputError) {
      return { ok: false, ...failure(400, 'invalid_id', 'The Archive identifier is invalid') }
    }
    return { ok: false, ...failure(500, 'internal_error', 'Unable to process this request') }
  }

  try {
    const metadata = await createArchiveClient().getMetadata(safeIdentifier, options?.signal)
    if (options?.requireMatchingIdentifier && metadata.metadata.identifier !== safeIdentifier) {
      return { ok: false, ...failure(502, 'invalid_archive_response', 'The Archive returned an invalid response') }
    }
    const normalized = normalizeArchiveRecording(safeIdentifier, metadata)
    const recording = normalized.recording

    if (recording.accessStatus === 'missing') {
      return { ok: false, ...failure(404, 'not_found', 'The Archive item was not found') }
    }

    const isRestricted = recording.accessStatus === 'restricted' ||
      recording.accessStatus === 'private' ||
      recording.accessRestrictedItem === true
    const isUnavailable = recording.accessStatus === 'unavailable'
    const isAmbiguous = recording.accessStatus === 'ambiguous'
    const publiclyListedStreamOnly = recording.accessRestrictedItem === true &&
      recording.collectionStreamOnly && recording.collectionInfo.includes('GratefulDead') &&
      ['unknown', 'stream_only'].includes(recording.accessStatus) &&
      metadata.metadata.identifier === safeIdentifier &&
      !Object.keys(metadata).some(key => /private|restrict|access/i.test(key) && key !== 'metadata') &&
      !Object.keys(metadata.metadata).some(key => /private|restrict|access/i.test(key) && key !== 'access-restricted-item') &&
      !['stream_only', 'stream-only', 'downloadable'].some(key => Object.prototype.hasOwnProperty.call(metadata.metadata, key)) &&
      !('is_dark' in metadata) && !('is_dark' in metadata.metadata)
    const isRedacted = (isRestricted && !publiclyListedStreamOnly) || isUnavailable || isAmbiguous
    if (isRedacted && process.env.NODE_ENV === 'development') {
      console.debug('[archive item] descriptions withheld', {
        reason: isRestricted ? 'item access restricted' : isUnavailable ? 'item unavailable' : 'item access ambiguous'
      })
    }
    const identityCounts = new Map<string, number>()
    for (const track of normalized.tracks) identityCounts.set(track.id, (identityCounts.get(track.id) ?? 0) + 1)
    const tracks = isRedacted
      ? []
      : normalized.tracks
        .filter(track => track.selectedFormat !== null)
        .map(({ id, title, discNumber, trackNumber, durationSeconds }, index) => ({
          ...(options?.includeTrackIds && identityCounts.get(id) === 1 ? { id: descriptiveTrackIdentity(id) } : {}),
          title: publicText(title),
          discNumber,
          trackNumber,
          durationSeconds,
          order: index + 1
        }))

    const availability: ArchiveItemAvailability = isUnavailable
      ? 'unavailable'
      : isRestricted && !publiclyListedStreamOnly
        ? 'restricted'
        : isAmbiguous
          ? 'ambiguous'
          : recording.accessStatus === 'stream_only' || recording.collectionStreamOnly
            ? 'stream_only'
            : tracks.length === 0
              ? 'no_compatible_audio'
              : 'unverified'

    const safeRecording: ArchiveItemRecording = isRedacted
      ? { identifier: recording.identifier, itemUrl: recording.itemUrl }
      : {
        identifier: recording.identifier,
        title: publicText(recording.title),
        artist: publicText(recording.artist),
        date: publicText(recording.concertDate),
        venue: publicText(recording.venue),
        location: publicText(recording.location),
        source: publicText(recording.source),
        attribution: publicText(recording.attribution),
        itemUrl: recording.itemUrl
      }

    return { ok: true, recording: safeRecording, availability, tracks }
  } catch (error) {
    return { ok: false, ...mapArchiveError(error) }
  }
}