import { NextRequest, NextResponse } from 'next/server'
import { ArchiveInputError, ArchiveResponseTooLargeError, ArchiveUpstreamError } from '@/lib/archive/errors'
import { createArchiveClient, validateArchiveIdentifier } from '@/lib/archive/client'
import { normalizeArchiveRecording } from '@/lib/archive/normalize'

const noStoreHeaders = { 'Cache-Control': 'no-store' }

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status, headers: noStoreHeaders })
}

export async function GET(req: NextRequest) {
  let id: string | null
  try {
    id = new URL(req.url).searchParams.get('id')
  } catch {
    return errorResponse(500, 'internal_error', 'Unable to process this request')
  }

  if (id === null) return errorResponse(400, 'missing_id', 'An Archive identifier is required')

  let identifier: string
  try {
    identifier = validateArchiveIdentifier(id)
  } catch (error) {
    if (error instanceof ArchiveInputError) {
      return errorResponse(400, 'invalid_id', 'The Archive identifier is invalid')
    }
    return errorResponse(500, 'internal_error', 'Unable to process this request')
  }

  try {
    const metadata = await createArchiveClient().getMetadata(identifier)
    const normalized = normalizeArchiveRecording(identifier, metadata)
    const recording = normalized.recording

    if (recording.accessStatus === 'missing') {
      return errorResponse(404, 'not_found', 'The Archive item was not found')
    }

    const isRestricted = recording.accessStatus === 'restricted' ||
      recording.accessStatus === 'private' ||
      recording.accessRestrictedItem === true
    const isUnavailable = recording.accessStatus === 'unavailable'
    const isAmbiguous = recording.accessStatus === 'ambiguous'
    const isRedacted = isRestricted || isUnavailable || isAmbiguous
    const tracks = isRedacted
      ? []
      : normalized.tracks
        .filter(track => track.selectedFormat !== null)
        .map(({ title, discNumber, trackNumber, durationSeconds, order }) => ({
          title,
          discNumber,
          trackNumber,
          durationSeconds,
          order
        }))

    const availability = isUnavailable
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

    const safeRecording = isRedacted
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

    return NextResponse.json(
      { recording: safeRecording, availability, tracks },
      { headers: noStoreHeaders }
    )
  } catch (error) {
    if (error instanceof ArchiveUpstreamError) {
      if (error.status === 404) {
        return errorResponse(404, 'not_found', 'The Archive item was not found')
      }
      if (error.code === 'timeout') {
        return errorResponse(504, 'archive_timeout', 'The Archive request timed out')
      }
      if (
        error.code === 'rate_limited' ||
        error.code === 'network' ||
        (error.code === 'upstream_http' && error.status !== undefined && error.status >= 500)
      ) {
        return errorResponse(503, 'archive_unavailable', 'The Archive service is temporarily unavailable')
      }
      return errorResponse(502, 'invalid_archive_response', 'The Archive returned an invalid response')
    }

    if (error instanceof ArchiveResponseTooLargeError) {
      return errorResponse(502, 'invalid_archive_response', 'The Archive returned an invalid response')
    }
    return errorResponse(500, 'internal_error', 'Unable to process this request')
  }
}
