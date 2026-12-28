import type { ArchiveItemRecording, ArchiveItemTrack } from '../archive/item-service'
import { replaceQueue } from '../player/queue'
import type { PlaybackQueueEntry } from '../player/types'

export type ArchiveDraftTrack =
  | { identity: Omit<PlaybackQueueEntry, 'entryId'>; error: null }
  | { identity: null; error: string }

function safeOptionalText(value: string | null | undefined): string | null {
  return value && value.trim() && value.length <= 500 && !/https?:\/\//i.test(value) ? value : null
}

export function archiveTrackForDraft(recording: ArchiveItemRecording, track: ArchiveItemTrack): ArchiveDraftTrack {
  if (!track.title || !track.title.trim() || track.title.length > 500 || /https?:\/\//i.test(track.title)) {
    return { identity: null, error: 'This track cannot be added because its title is missing or invalid.' }
  }
  const identity = {
    recordingId: recording.identifier,
    trackId: track.id ?? '',
    title: track.title,
    date: safeOptionalText(recording.date),
    venue: safeOptionalText(recording.venue),
    durationSeconds: track.durationSeconds !== null && Number.isFinite(track.durationSeconds) && track.durationSeconds >= 0 && track.durationSeconds <= 86400 ? track.durationSeconds : null,
    sourceType: null
  }
  try {
    replaceQueue([{ ...identity, entryId: 'validation' }])
    return { identity, error: null }
  } catch {
    return { identity: null, error: 'This track cannot be added because its recording identity is invalid.' }
  }
}