import { addQueueEntries, adjacentQueueEntryId, entryAfterRemoval, removeQueueEntry, reorderQueue, replaceQueue } from './queue'
import { PLAYER_STORAGE_KEY, restorePlaybackSnapshot, serializePlaybackSnapshot } from './persistence'
import { DEFAULT_PLAYBACK_STATE, denyPlaybackSource, denyPlaybackSourcePolicy } from './types'
import type { PlaybackEvent, PlaybackMediaPort, PlaybackMediaSession, PlaybackQueueEntry, PlaybackSourcePolicy, PlaybackSourceResolver, PlaybackState } from './types'

async function resolveWithCancellation(resolver: PlaybackSourceResolver, entry: PlaybackQueueEntry, signal: AbortSignal) {
  const resolutionController = new AbortController()
  let abort: (() => void) | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => {
      resolutionController.abort()
      reject(new Error('Playback resolution cancelled'))
    }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    timeout = setTimeout(() => {
      resolutionController.abort()
      reject(new Error('Playback resolution timed out'))
    }, 10_000)
  })
  try {
    let resolution: ReturnType<PlaybackSourceResolver['resolve']>
    try {
      resolution = resolver.resolve(entry, resolutionController.signal)
    } catch (error) {
      resolution = Promise.reject(error)
    }
    return await Promise.race([resolution, cancelled])
  } finally {
    if (abort) signal.removeEventListener('abort', abort)
    if (timeout !== undefined) clearTimeout(timeout)
  }
}

function validatePlaybackSource(source: unknown, entry: PlaybackQueueEntry, policy: PlaybackSourcePolicy) {
  if (typeof source !== 'object' || source === null || Array.isArray(source)) {
    throw new Error('Playback source is malformed')
  }
  const sourceRecord = source as Record<string, unknown>
  if (Object.keys(sourceRecord).length !== 1 || typeof sourceRecord.url !== 'string' || sourceRecord.url.trim() !== sourceRecord.url || sourceRecord.url.length > 2048) {
    throw new Error('Playback source is malformed')
  }

  let url: URL
  try {
    url = new URL(sourceRecord.url)
  } catch {
    throw new Error('Playback source URL is invalid')
  }
  const authorized = policy.isAuthorized(url, entry)
  const authorizedBlob = url.protocol === 'blob:' && authorized
  if (!url.protocol || (!url.hostname && !authorizedBlob) || url.username || url.password || !authorized) {
    throw new Error('Playback source is not authorized')
  }

  return { url: url.href }
}

function hasPlaybackStateChanged(current: PlaybackState, next: PlaybackState): boolean {
  if (current.activeEntryId !== next.activeEntryId || current.status !== next.status ||
    current.positionSeconds !== next.positionSeconds || current.durationSeconds !== next.durationSeconds ||
    current.volume !== next.volume || current.muted !== next.muted || current.error !== next.error ||
    current.queue.length !== next.queue.length) return true

  return current.queue.some((entry, index) => {
    const nextEntry = next.queue[index]
    return entry.entryId !== nextEntry.entryId || entry.recordingId !== nextEntry.recordingId ||
      entry.trackId !== nextEntry.trackId || entry.title !== nextEntry.title || entry.date !== nextEntry.date ||
      entry.venue !== nextEntry.venue || entry.durationSeconds !== nextEntry.durationSeconds ||
      entry.sourceType !== nextEntry.sourceType
  })
}

export interface PlaybackStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface PlaybackEngineOptions {
  media: PlaybackMediaPort
  resolver?: PlaybackSourceResolver
  sourcePolicy?: PlaybackSourcePolicy
  storage?: PlaybackStorage | null
  onStateChange?: (state: PlaybackState) => void
}

export class PlaybackEngine {
  private readonly media: PlaybackMediaPort
  private readonly resolver: PlaybackSourceResolver
  private readonly sourcePolicy: PlaybackSourcePolicy
  private readonly storage: PlaybackStorage | null
  private readonly onStateChange: ((state: PlaybackState) => void) | undefined
  private readonly subscribers = new Set<() => void>()
  private state = DEFAULT_PLAYBACK_STATE
  private requestGeneration = 0
  private resolverController: AbortController | null = null
  private resolvedEntryId: string | null = null
  private resolvedSource: { url: string } | null = null
  private activeMediaSessionId: number | null = null
  private disposed = false

  constructor(options: PlaybackEngineOptions) {
    this.media = options.media
    this.resolver = options.resolver ?? denyPlaybackSource
    this.sourcePolicy = options.sourcePolicy ?? denyPlaybackSourcePolicy
    this.storage = options.storage ?? null
    this.onStateChange = options.onStateChange
  }

  getState(): PlaybackState {
    return this.state
  }

  subscribe = (listener: () => void): (() => void) => {
    this.subscribers.add(listener)
    return () => this.subscribers.delete(listener)
  }

  getMediaSessionId(): number | null {
    return this.activeMediaSessionId
  }

  restore(): PlaybackState {
    if (this.storage) {
      try {
        const saved = this.storage.getItem(PLAYER_STORAGE_KEY)
        if (saved) {
          const restored = restorePlaybackSnapshot(JSON.parse(saved) as unknown)
          if (restored) this.commit(restored)
        }
      } catch {}
    }
    this.media.setSession?.(null)
    this.media.pause()
    this.media.setSource(null)
    this.media.setVolume(this.state.volume)
    this.media.setMuted(this.state.muted)
    return this.state
  }

  add(entries: PlaybackQueueEntry[]): void {
    this.commit({ ...this.state, queue: addQueueEntries(this.state.queue, entries) })
    if (!this.state.activeEntryId && entries[0]) this.select(entries[0].entryId)
  }

  remove(entryId: string): void {
    const activeEntryId = entryAfterRemoval(this.state.queue, entryId, this.state.activeEntryId)
    const queue = removeQueueEntry(this.state.queue, entryId)
    if (entryId === this.state.activeEntryId) {
      this.invalidateResolution()
      this.clearResolvedSource()
      this.media.pause()
      this.media.setSource(null)
      this.commit({ ...this.state, queue, activeEntryId, status: activeEntryId ? 'paused' : 'idle', positionSeconds: 0, durationSeconds: queue.find(entry => entry.entryId === activeEntryId)?.durationSeconds ?? null, error: null })
    } else {
      this.commit({ ...this.state, queue, activeEntryId })
    }
  }

  replace(entries: PlaybackQueueEntry[]): void {
    const queue = replaceQueue(entries)
    this.invalidateResolution()
    this.clearResolvedSource()
    this.media.pause()
    this.media.setSource(null)
    this.commit({ ...this.state, queue, activeEntryId: queue[0]?.entryId ?? null, status: queue.length ? 'paused' : 'idle', positionSeconds: 0, durationSeconds: queue[0]?.durationSeconds ?? null, error: null })
  }

  reorder(entryIds: string[]): void {
    this.commit({ ...this.state, queue: reorderQueue(this.state.queue, entryIds) })
  }

  clear(): void {
    this.invalidateResolution()
    this.clearResolvedSource()
    this.media.pause()
    this.media.setSource(null)
    this.commit({ ...DEFAULT_PLAYBACK_STATE, volume: this.state.volume, muted: this.state.muted })
  }

  select(entryId: string): void {
    const entry = this.state.queue.find(item => item.entryId === entryId)
    if (!entry) return
    this.invalidateResolution()
    this.clearResolvedSource()
    this.media.pause()
    this.media.setSource(null)
    this.media.seek(0)
    this.commit({ ...this.state, activeEntryId: entryId, status: 'paused', positionSeconds: 0, durationSeconds: entry.durationSeconds, error: null })
  }

  async play(): Promise<void> {
    if (this.state.status === 'ended' && this.state.queue[0]) {
      this.select(this.state.queue[0].entryId)
    }
    const entry = this.state.queue.find(item => item.entryId === this.state.activeEntryId)
    if (!entry || this.disposed) return

    if (this.resolvedEntryId !== entry.entryId || !this.resolvedSource) {
      this.clearResolvedSource()
    }
    this.resolverController?.abort()
    this.requestGeneration += 1
    const generation = this.requestGeneration
    const controller = new AbortController()
    this.resolverController = controller
    this.commit({ ...this.state, status: 'loading', error: null })
    let attemptingMediaPlay = false
    try {
      const resolved = this.resolvedSource ?? await resolveWithCancellation(this.resolver, entry, controller.signal)
      if (!this.isCurrent(generation, controller, entry.entryId)) return
      const source = this.resolvedSource ?? validatePlaybackSource(resolved, entry, this.sourcePolicy)
      const session: PlaybackMediaSession = { entryId: entry.entryId, sessionId: generation }
      const sourceChanged = this.resolvedSource !== source || this.resolvedEntryId !== entry.entryId
      this.activeMediaSessionId = generation
      if (sourceChanged) this.media.setSource(source, session)
      else this.media.setSession?.(session)
      this.resolvedSource = source
      this.resolvedEntryId = entry.entryId
      this.media.seek(this.state.positionSeconds)
      if (!this.isCurrent(generation, controller, entry.entryId)) return
      this.media.setVolume(this.state.volume)
      this.media.setMuted(this.state.muted)
      attemptingMediaPlay = true
      await this.media.play()
      if (!this.isCurrent(generation, controller, entry.entryId)) {
        if (this.activeMediaSessionId === null) this.media.pause()
        return
      }
      this.commit({ ...this.state, status: 'playing', error: null })
    } catch (error) {
      if (!this.isCurrent(generation, controller, entry.entryId)) return
      this.clearResolvedSource()
      try { this.media.pause() } catch {}
      this.media.setSource(null)
      const blocked = attemptingMediaPlay && typeof error === 'object' && error !== null && 'name' in error && error.name === 'NotAllowedError'
      this.commit({ ...this.state, status: 'error', error: blocked ? 'Playback was blocked. Press Play to retry.' : 'Playback is unavailable' })
    }
  }

  async restart(): Promise<void> {
    const entryId = this.state.activeEntryId
    if (!entryId || this.disposed) return
    this.select(entryId)
    await this.play()
  }

  pause(): void {
    this.invalidateResolution()
    this.clearResolvedSource()
    this.media.pause()
    this.media.setSource(null)
    if (this.state.activeEntryId) this.commit({ ...this.state, status: 'paused', error: null })
  }

  async next(): Promise<void> {
    const nextEntryId = adjacentQueueEntryId(this.state.queue, this.state.activeEntryId, 1)
    if (!nextEntryId) {
      this.invalidateResolution()
      this.clearResolvedSource()
      this.media.pause()
      this.media.setSource(null)
      this.commit({ ...this.state, status: 'ended', positionSeconds: this.state.durationSeconds ?? this.state.positionSeconds, error: null })
      return
    }
    this.select(nextEntryId)
    await this.play()
  }

  async previous(): Promise<void> {
    const previousEntryId = adjacentQueueEntryId(this.state.queue, this.state.activeEntryId, -1)
    if (!previousEntryId) {
      this.seek(0)
      return
    }
    this.select(previousEntryId)
    await this.play()
  }

  seek(positionSeconds: number): void {
    if (!Number.isFinite(positionSeconds)) return
    const limit = this.state.durationSeconds ?? Number.MAX_SAFE_INTEGER
    const position = Math.max(0, Math.min(limit, positionSeconds))
    this.media.seek(position)
    this.commit({ ...this.state, status: this.state.status === 'ended' ? 'paused' : this.state.status, positionSeconds: position })
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return
    const normalized = Math.max(0, Math.min(1, volume))
    this.media.setVolume(normalized)
    this.commit({ ...this.state, volume: normalized })
  }

  setMuted(muted: boolean): void {
    this.media.setMuted(muted)
    this.commit({ ...this.state, muted })
  }

  /**
   * Native media listeners should still explicitly handle rejection, for example with
   * `void engine.handleMediaEvent(event, entryId, sessionId).catch(reportPlaybackError)`.
   */
  async handleMediaEvent(event: PlaybackEvent, entryId: string, sessionId: number): Promise<void> {
    if (this.activeMediaSessionId === null || entryId !== this.state.activeEntryId || sessionId !== this.activeMediaSessionId || this.disposed) return
    if (event.type === 'ended') {
      try {
        await this.next()
      } catch {
        if (entryId !== this.state.activeEntryId || sessionId !== this.activeMediaSessionId || this.disposed) return
        this.invalidateResolution()
        this.activeMediaSessionId = null
        try { this.media.pause() } catch {}
        this.commit({ ...this.state, status: 'error', error: 'Playback is unavailable' })
      }
      return
    } else if (event.type === 'loading') {
      this.commit({ ...this.state, status: 'loading' })
    } else if (event.type === 'waiting') {
      this.commit({ ...this.state, status: 'buffering' })
    } else if (event.type === 'playing') {
      this.commit({ ...this.state, status: 'playing' })
    } else if (event.type === 'paused') {
      this.invalidateResolution()
      this.clearResolvedSource()
      this.media.setSource(null)
      this.commit({ ...this.state, status: 'paused', error: null })
    } else if (event.type === 'error') {
      this.invalidateResolution()
      this.clearResolvedSource()
      try { this.media.pause() } catch {}
      this.media.setSource(null)
      this.commit({ ...this.state, status: 'error', error: 'Playback is unavailable' })
    } else {
      if (!Number.isFinite(event.positionSeconds) || event.positionSeconds < 0) return
      const durationSeconds = event.durationSeconds !== null && Number.isFinite(event.durationSeconds) && event.durationSeconds >= 0
        ? event.durationSeconds
        : null
      const positionSeconds = durationSeconds === null
        ? event.positionSeconds
        : Math.min(event.positionSeconds, durationSeconds)
      this.commit({ ...this.state, positionSeconds, durationSeconds })
    }
  }

  dispose(): void {
    this.disposed = true
    this.invalidateResolution()
    this.clearResolvedSource()
    this.media.setSession?.(null)
    this.media.pause()
    this.media.setSource(null)
  }

  private invalidateResolution(): void {
    this.requestGeneration += 1
    this.resolverController?.abort()
    this.resolverController = null
  }

  private clearResolvedSource(): void {
    this.resolvedEntryId = null
    this.resolvedSource = null
    this.activeMediaSessionId = null
    this.media.setSession?.(null)
  }

  private isCurrent(generation: number, controller: AbortController, entryId: string): boolean {
    return !this.disposed && !controller.signal.aborted && generation === this.requestGeneration && entryId === this.state.activeEntryId
  }

  private commit(state: PlaybackState): void {
    if (!hasPlaybackStateChanged(this.state, state)) return
    for (const entry of state.queue) Object.freeze(entry)
    Object.freeze(state.queue)
    Object.freeze(state)
    this.state = state
    try {
      this.storage?.setItem(PLAYER_STORAGE_KEY, serializePlaybackSnapshot(state))
    } catch {}
    try { this.onStateChange?.(state) } catch {}
    for (const listener of this.subscribers) {
      try { listener() } catch {}
    }
  }
}