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

function descriptiveTrackIdentity(id: string): string {
  return `archive-sha256:${createHash('sha256').update(id, 'utf8').digest('hex')}`
}

export async function getArchiveItem(identifier: string | null, options?: { includeTrackIds?: boolean }): Promise<ArchiveItemResult> {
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
    const metadata = await createArchiveClient().getMetadata(safeIdentifier)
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
    const isRedacted = isRestricted || isUnavailable || isAmbiguous
    const identityCounts = new Map<string, number>()
    for (const track of normalized.tracks) identityCounts.set(track.id, (identityCounts.get(track.id) ?? 0) + 1)
    const tracks = isRedacted
      ? []
      : normalized.tracks
        .filter(track => track.selectedFormat !== null)
        .map(({ id, title, discNumber, trackNumber, durationSeconds, order }) => ({
          ...(options?.includeTrackIds && identityCounts.get(id) === 1 ? { id: descriptiveTrackIdentity(id) } : {}),
          title,
          discNumber,
          trackNumber,
          durationSeconds,
          order
        }))

    const availability: ArchiveItemAvailability = isUnavailable
      ? 'unavailable'
      : isRestricted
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
        title: recording.title,
        artist: recording.artist,
        date: recording.concertDate,
        venue: recording.venue,
        location: recording.location,
        source: recording.source,
        attribution: recording.attribution,
        itemUrl: recording.itemUrl
      }

    return { ok: true, recording: safeRecording, availability, tracks }
  } catch (error) {
    return { ok: false, ...mapArchiveError(error) }
  }
}