import type { PlaybackQueueEntry } from './types'

export const MAX_PLAYBACK_QUEUE_ENTRIES = 500
const MAX_QUEUE_TEXT_LENGTH = 500
const MAX_QUEUE_DURATION_SECONDS = 24 * 60 * 60

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeQueueEntry(value: PlaybackQueueEntry): PlaybackQueueEntry {
  if (!isRecord(value) || 'url' in value || 'playbackUrl' in value || 'audioUrl' in value) {
    throw new Error('Queue entries must not contain media URLs')
  }
  const requiredText = [value.entryId, value.recordingId, value.trackId, value.title]
  const optionalText = [value.date, value.venue, value.sourceType]
  const containsUrl = (text: unknown) => typeof text === 'string' && /https?:\/\//i.test(text)
  if (requiredText.some(text => typeof text !== 'string' || text.trim().length === 0 || text.length > MAX_QUEUE_TEXT_LENGTH || containsUrl(text))) {
    throw new Error('Queue entry identity and title must be safe text')
  }
  if (optionalText.some(text => text !== null && (typeof text !== 'string' || text.length > MAX_QUEUE_TEXT_LENGTH || containsUrl(text)))) {
    throw new Error('Queue entry metadata must be safe text')
  }
  if (value.durationSeconds !== null && (!Number.isFinite(value.durationSeconds) || value.durationSeconds < 0 || value.durationSeconds > MAX_QUEUE_DURATION_SECONDS)) {
    throw new Error('Queue duration is invalid')
  }
  return {
    entryId: value.entryId,
    recordingId: value.recordingId,
    trackId: value.trackId,
    title: value.title,
    date: value.date?.trim() ? value.date : null,
    venue: value.venue?.trim() ? value.venue : null,
    durationSeconds: value.durationSeconds,
    sourceType: value.sourceType?.trim() ? value.sourceType : null
  }
}

export function addQueueEntries(
  queue: PlaybackQueueEntry[],
  entries: PlaybackQueueEntry[]
): PlaybackQueueEntry[] {
  if (queue.length + entries.length > MAX_PLAYBACK_QUEUE_ENTRIES) {
    throw new Error(`Playback queue cannot exceed ${MAX_PLAYBACK_QUEUE_ENTRIES} entries`)
  }
  const combined = [...queue, ...entries].map(safeQueueEntry)
  assertUniqueEntryIds(combined)
  return combined
}

export function removeQueueEntry(queue: PlaybackQueueEntry[], entryId: string): PlaybackQueueEntry[] {
  return queue.filter(entry => entry.entryId !== entryId)
}

export function replaceQueue(queue: PlaybackQueueEntry[]): PlaybackQueueEntry[] {
  if (queue.length > MAX_PLAYBACK_QUEUE_ENTRIES) {
    throw new Error(`Playback queue cannot exceed ${MAX_PLAYBACK_QUEUE_ENTRIES} entries`)
  }
  const safeEntries = queue.map(safeQueueEntry)
  assertUniqueEntryIds(safeEntries)
  return safeEntries
}

export function reorderQueue(queue: PlaybackQueueEntry[], entryIds: string[]): PlaybackQueueEntry[] {
  if (entryIds.length !== queue.length || new Set(entryIds).size !== queue.length) return queue
  const entries = new Map(queue.map(entry => [entry.entryId, entry]))
  if (entryIds.some(entryId => !entries.has(entryId))) return queue
  const reordered: PlaybackQueueEntry[] = []
  for (const entryId of entryIds) {
    const entry = entries.get(entryId)
    if (!entry) return queue
    reordered.push(entry)
  }
  return reordered
}

function assertUniqueEntryIds(queue: PlaybackQueueEntry[]): void {
  const entryIds = new Set(queue.map(entry => entry.entryId))
  if (entryIds.size !== queue.length) throw new Error('Queue entry IDs must be unique')
}

export function adjacentQueueEntryId(
  queue: PlaybackQueueEntry[],
  activeEntryId: string | null,
  direction: -1 | 1
): string | null {
  if (queue.length === 0) return null
  const activeIndex = queue.findIndex(entry => entry.entryId === activeEntryId)
  if (activeIndex < 0) return direction === 1 ? queue[0].entryId : queue[queue.length - 1].entryId
  const nextIndex = activeIndex + direction
  return nextIndex >= 0 && nextIndex < queue.length ? queue[nextIndex].entryId : null
}

export function entryAfterRemoval(
  queue: PlaybackQueueEntry[],
  removedEntryId: string,
  activeEntryId: string | null
): string | null {
  if (activeEntryId !== removedEntryId) return activeEntryId
  const removedIndex = queue.findIndex(entry => entry.entryId === removedEntryId)
  if (removedIndex < 0) return queue[0]?.entryId ?? null
  return queue[removedIndex + 1]?.entryId ?? queue[removedIndex - 1]?.entryId ?? null
}