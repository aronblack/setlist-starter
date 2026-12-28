import 'server-only'
import { createArchiveClient, validateArchiveIdentifier } from './client'
import { descriptiveTrackIdentity } from './item-service'
import { normalizeArchiveRecording } from './normalize'
import type { ArchiveMetadataResponse } from './types'

export interface ConsultationIdentity {
  recordingId: string
  trackId: string
}

export type ConsultationResult = {
  authorization: 'deny'
  inspection: 'unavailable' | 'indeterminate' | 'candidate'
}

const unavailable: ConsultationResult = { authorization: 'deny', inspection: 'unavailable' }
const indeterminate: ConsultationResult = { authorization: 'deny', inspection: 'indeterminate' }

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

export async function consultArchivePlayback(
  identity: ConsultationIdentity,
  options: {
    mode: string | undefined
    getMetadata?: (identifier: string, signal?: AbortSignal) => Promise<ArchiveMetadataResponse>
    signal?: AbortSignal
  }
): Promise<ConsultationResult> {
  if (options.mode !== 'inspect' || !parseConsultationIdentity(identity)) return unavailable

  try {
    const getMetadata = options.getMetadata ?? ((identifier, signal) => createArchiveClient().getMetadata(identifier, signal))
    const metadata = await getMetadata(identity.recordingId, options.signal)
    if (options.signal?.aborted || !metadata || !metadata.metadata || metadata.metadata.identifier !== identity.recordingId ||
      !Array.isArray(metadata.files) || metadata.files.length > 500) return unavailable
    if (!metadata.files.every(file => file && typeof file === 'object' && !Array.isArray(file) &&
      typeof file.name === 'string' && file.name.length > 0 && file.name.length <= 255)) return unavailable
    const names = metadata.files.map(file => file.name as string)
    if (new Set(names).size !== names.length) return unavailable

    const normalized = normalizeArchiveRecording(identity.recordingId, metadata)
    if (normalized.recording.accessStatus !== 'public' || normalized.recording.accessRestrictedItem !== false ||
      normalized.recording.collectionStreamOnly) return unavailable
    const matching = normalized.tracks.filter(track => descriptiveTrackIdentity(track.id) === identity.trackId)
    if (matching.length !== 1) return unavailable
    const track = matching[0]
    const original = metadata.files.find(file => file.name === track.originalFilename)
    if (Object.keys(metadata).some(key => !['metadata', 'files'].includes(key)) ||
      Object.keys(metadata.metadata).some(key => !['identifier', 'access', 'access-restricted-item'].includes(key)) ||
      metadata.files.length !== 1 || !original || original.source !== 'original' || (original.private !== 'false' && original.private !== false) ||
      Object.keys(original).some(key => !['name', 'source', 'private', 'title', 'track', 'disc', 'length'].includes(key)) ||
      Object.prototype.hasOwnProperty.call(original, 'original') || track.selectedFormat !== 'mp3' ||
      track.originalFilename !== track.selectedFilename || track.originalFilePrivate !== false || track.selectedFilePrivate !== false) return indeterminate

    return { authorization: 'deny', inspection: 'candidate' }
  } catch {
    return unavailable
  }
}