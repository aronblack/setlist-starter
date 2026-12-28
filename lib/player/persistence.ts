import type { PlaybackQueueEntry, PlaybackQueueSnapshot, PlaybackState } from './types'
import { MAX_PLAYBACK_QUEUE_ENTRIES } from './queue'

export const PLAYER_STORAGE_KEY = 'gd:player:state:v1'
const MAX_TEXT_LENGTH = 500
const MAX_DURATION_SECONDS = 24 * 60 * 60

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readText(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > MAX_TEXT_LENGTH || /https?:\/\//i.test(value)) {
    return null
  }
  return value
}

function readDuration(value: unknown): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_DURATION_SECONDS) return null
  return value
}

function parseEntry(value: unknown): PlaybackQueueEntry | null {
  if (!isRecord(value)) return null
  if ('url' in value || 'playbackUrl' in value || 'audioUrl' in value) return null
  const entryId = readText(value.entryId)
  const recordingId = readText(value.recordingId)
  const trackId = readText(value.trackId)
  const title = readText(value.title)
  if (!entryId || !recordingId || !trackId || !title) return null
  const date = value.date === null ? null : readText(value.date)
  const venue = value.venue === null ? null : readText(value.venue)
  const sourceType = value.sourceType === null ? null : readText(value.sourceType)
  if ((value.date !== null && date === null) ||
    (value.venue !== null && venue === null) ||
    (value.sourceType !== null && sourceType === null)) return null
  const durationSeconds = readDuration(value.durationSeconds)
  if (value.durationSeconds !== null && durationSeconds === null) return null

  return {
    entryId,
    recordingId,
    trackId,
    title,
    date,
    venue,
    durationSeconds,
    sourceType
  }
}

export function parsePlaybackSnapshot(value: unknown): PlaybackQueueSnapshot | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.queue) || value.queue.length > MAX_PLAYBACK_QUEUE_ENTRIES) return null
  const queue = value.queue.map(parseEntry)
  const entries = queue.filter((entry): entry is PlaybackQueueEntry => entry !== null)
  if (entries.length !== queue.length) return null
  if (new Set(entries.map(entry => entry.entryId)).size !== entries.length) return null
  if (value.activeEntryId !== null && (typeof value.activeEntryId !== 'string' || !entries.some(entry => entry.entryId === value.activeEntryId))) return null
  if (typeof value.positionSeconds !== 'number' || !Number.isFinite(value.positionSeconds) || value.positionSeconds < 0) return null
  if (typeof value.volume !== 'number' || !Number.isFinite(value.volume)) return null
  if (typeof value.muted !== 'boolean') return null
  if ('completed' in value && typeof value.completed !== 'boolean') return null
  if (value.completed === true && value.activeEntryId === null) return null
  const hasDuration = 'durationSeconds' in value
  const durationSeconds = readDuration(value.durationSeconds)
  if (hasDuration && (value.activeEntryId === null || (value.durationSeconds !== null && durationSeconds === null))) return null

  const active = entries.find(entry => entry.entryId === value.activeEntryId)
  const maximumPosition = (hasDuration ? durationSeconds : active?.durationSeconds) ?? Number.MAX_SAFE_INTEGER
  return {
    version: 1,
    queue: entries,
    activeEntryId: value.activeEntryId,
    positionSeconds: Math.min(value.positionSeconds, maximumPosition),
    ...(hasDuration ? { durationSeconds } : {}),
    volume: Math.max(0, Math.min(1, value.volume)),
    muted: value.muted,
    ...(value.completed === true ? { completed: true } : {})
  }
}

export function serializePlaybackSnapshot(state: PlaybackState): string {
  const snapshot: PlaybackQueueSnapshot = {
    version: 1,
    queue: state.queue,
    activeEntryId: state.activeEntryId,
    positionSeconds: state.positionSeconds,
    ...(state.activeEntryId && (state.durationSeconds === null || readDuration(state.durationSeconds) !== null)
      ? { durationSeconds: state.durationSeconds }
      : {}),
    volume: state.volume,
    muted: state.muted,
    ...(state.status === 'ended' && state.activeEntryId ? { completed: true } : {})
  }
  const validatedSnapshot = parsePlaybackSnapshot(snapshot)
  if (!validatedSnapshot) throw new Error('Invalid playback snapshot')
  return JSON.stringify(validatedSnapshot)
}

export function restorePlaybackSnapshot(value: unknown): PlaybackState | null {
  const snapshot = parsePlaybackSnapshot(value)
  if (!snapshot) return null
  return {
    queue: snapshot.queue,
    activeEntryId: snapshot.activeEntryId,
    status: snapshot.completed ? 'ended' : snapshot.activeEntryId ? 'paused' : 'idle',
    positionSeconds: snapshot.positionSeconds,
    durationSeconds: 'durationSeconds' in snapshot
      ? snapshot.durationSeconds ?? null
      : snapshot.queue.find(entry => entry.entryId === snapshot.activeEntryId)?.durationSeconds ?? null,
    volume: snapshot.volume,
    muted: snapshot.muted,
    error: null
  }
}