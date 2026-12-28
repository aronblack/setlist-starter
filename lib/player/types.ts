export interface PlaybackQueueEntry {
  entryId: string
  recordingId: string
  trackId: string
  title: string
  date: string | null
  venue: string | null
  durationSeconds: number | null
  sourceType: string | null
}

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error'

export interface PlaybackState {
  queue: PlaybackQueueEntry[]
  activeEntryId: string | null
  status: PlaybackStatus
  positionSeconds: number
  durationSeconds: number | null
  volume: number
  muted: boolean
  error: string | null
}

export interface PlaybackQueueSnapshot {
  version: 1
  queue: PlaybackQueueEntry[]
  activeEntryId: string | null
  positionSeconds: number
  durationSeconds?: number | null
  volume: number
  muted: boolean
  completed?: boolean
}

export interface PlaybackSource {
  url: string
}

export interface PlaybackMediaSession {
  entryId: string
  sessionId: number
}

export interface PlaybackSourcePolicy {
  isAuthorized(url: URL, entry: PlaybackQueueEntry): boolean
}

export interface PlaybackSourceResolver {
  resolve(entry: PlaybackQueueEntry, signal: AbortSignal): Promise<PlaybackSource>
}

export interface PlaybackMediaPort {
  /** Passing null clears the currently assigned media source. */
  setSource(source: PlaybackSource | null, session?: PlaybackMediaSession): void
  setSession?(session: PlaybackMediaSession | null): void
  play(): Promise<void>
  pause(): void
  seek(positionSeconds: number): void
  setVolume(volume: number): void
  setMuted(muted: boolean): void
}

export type PlaybackEvent =
  | { type: 'time'; positionSeconds: number; durationSeconds: number | null }
  | { type: 'loading' }
  | { type: 'waiting' }
  | { type: 'playing' }
  | { type: 'paused' }
  | { type: 'ended' }
  | { type: 'error'; message: string }

export const DEFAULT_PLAYBACK_STATE: PlaybackState = {
  queue: Object.freeze([]) as unknown as PlaybackQueueEntry[],
  activeEntryId: null,
  status: 'idle',
  positionSeconds: 0,
  durationSeconds: null,
  volume: 1,
  muted: false,
  error: null
}

Object.freeze(DEFAULT_PLAYBACK_STATE)

export const denyPlaybackSourcePolicy: PlaybackSourcePolicy = {
  isAuthorized() {
    return false
  }
}

export const denyPlaybackSource: PlaybackSourceResolver = {
  async resolve() {
    throw new Error('Playback source is not authorized')
  }
}