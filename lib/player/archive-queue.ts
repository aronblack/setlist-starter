import type { ArchiveItemRecording, ArchiveItemTrack } from '../archive/item-service'
import type { PlaybackController } from './controller'
import type { PlaybackQueueEntry } from './types'

const pendingChecks = new WeakMap<PlaybackController, { request: AbortController; cancel: () => void }>()

function safeOptionalText(value: string | null | undefined): string | null {
  return value && value.trim() && value.length <= 500 && !/https?:\/\//i.test(value) ? value : null
}

export function beginArchivePlaybackAction(
  controller: PlaybackController,
  request: AbortController,
  getPlaybackIntent: () => { request: AbortController; version: number } | null
): number {
  pendingChecks.get(controller)?.cancel()
  const intent = controller.beginIntent()
  pendingChecks.set(controller, {
    request,
    cancel: () => cancelArchivePlaybackAction(controller, request, getPlaybackIntent())
  })
  return intent
}

export function finishArchivePlaybackAction(controller: PlaybackController, request: AbortController): void {
  if (pendingChecks.get(controller)?.request === request) pendingChecks.delete(controller)
}

export function cancelArchivePlaybackAction(
  controller: PlaybackController,
  request: AbortController | null,
  playbackIntent: { request: AbortController; version: number } | null
): void {
  request?.abort()
  if (request && playbackIntent?.request === request) controller.pausePendingIntent(playbackIntent.version)
}

export async function eligibleArchiveEntries(
  recording: ArchiveItemRecording,
  tracks: ArchiveItemTrack[],
  signal: AbortSignal,
  makeId: () => string = () => crypto.randomUUID()
): Promise<{ entries: PlaybackQueueEntry[], excluded: number, truncated: boolean }> {
  const seen = new Set<string>()
  const candidates: ArchiveItemTrack[] = []
  let excluded = 0
  for (const track of tracks) {
    if (!track.id) { excluded += 1; continue }
    if (seen.has(track.id)) continue
    seen.add(track.id)
    candidates.push(track)
  }
  if (signal.aborted) throw new Error('Playback action cancelled')
  const truncated = candidates.length > 500
  const entries = candidates.slice(0, 500).map(track => ({
    entryId: makeId(),
    recordingId: recording.identifier,
    trackId: track.id!,
    title: track.title ?? 'Title not listed',
    date: safeOptionalText(recording.date),
    venue: safeOptionalText(recording.venue),
    durationSeconds: track.durationSeconds !== null && Number.isFinite(track.durationSeconds) && track.durationSeconds >= 0 && track.durationSeconds <= 86400 ? track.durationSeconds : null,
    sourceType: null
  }))
  return { entries, excluded, truncated }
}