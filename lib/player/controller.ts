import { DEFAULT_PLAYBACK_STATE } from './types'
import { adjacentQueueEntryId } from './queue'
import type { PlaybackQueueEntry, PlaybackState } from './types'
import type { PlaybackEngine } from './engine'

export type PlaybackRuntimeStatus = 'initializing' | 'ready' | 'error'

export function createPlaybackSelection<T>(selector: (state: PlaybackState) => T, isEqual: (left: T, right: T) => boolean, committed: () => { value: T } | null) {
  let hasSnapshot = false
  let previousSnapshot: PlaybackState
  let previousSelection: T
  return (snapshot: PlaybackState): T => {
    if (hasSnapshot && Object.is(previousSnapshot, snapshot)) return previousSelection
    const selection = selector(snapshot)
    if (hasSnapshot && isEqual(previousSelection, selection)) {
      previousSnapshot = snapshot
      return previousSelection
    }
    const previous = !hasSnapshot ? committed() : null
    previousSelection = previous && isEqual(previous.value, selection) ? previous.value : selection
    hasSnapshot = true
    previousSnapshot = snapshot
    return previousSelection
  }
}

export class PlaybackController {
  private snapshot = DEFAULT_PLAYBACK_STATE
  private engine: PlaybackEngine | null = null
  private readonly listeners = new Set<() => void>()
  private readonly runtimeListeners = new Set<() => void>()
  private runtimeStatus: PlaybackRuntimeStatus = 'initializing'
  private intentVersion = 0
  private pendingPlayIntent: number | null = null
  private pendingPlayStarted = false

  beginIntent(): number {
    this.intentVersion += 1
    return this.intentVersion
  }

  isCurrentIntent(version: number): boolean {
    return this.intentVersion === version
  }

  currentIntent(): number {
    return this.intentVersion
  }

  pausePendingIntent(version: number): void {
    if (this.pendingPlayIntent === version && !this.pendingPlayStarted &&
      (this.snapshot.status === 'loading' || this.snapshot.status === 'buffering')) this.pause()
  }

  replaceIfCurrentIntent(version: number, entries: PlaybackQueueEntry[], signal?: AbortSignal): boolean {
    if (signal?.aborted || !this.isCurrentIntent(version)) return false
    this.replace(entries)
    return true
  }

  subscribeRuntime = (listener: () => void): (() => void) => {
    this.runtimeListeners.add(listener)
    return () => this.runtimeListeners.delete(listener)
  }

  getRuntimeStatus = (): PlaybackRuntimeStatus => this.runtimeStatus

  getServerRuntimeStatus = (): PlaybackRuntimeStatus => 'initializing'

  setRuntimeStatus(status: PlaybackRuntimeStatus): void {
    if (this.runtimeStatus === status) return
    this.runtimeStatus = status
    for (const listener of this.runtimeListeners) {
      try { listener() } catch {}
    }
  }

  subscribeSelector<T>(selector: (state: PlaybackState) => T, listener: () => void): () => void {
    let selected = selector(this.snapshot)
    return this.subscribe(() => {
      const next = selector(this.snapshot)
      if (Object.is(selected, next)) return
      selected = next
      listener()
    })
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): PlaybackState => this.snapshot

  getServerSnapshot = (): PlaybackState => DEFAULT_PLAYBACK_STATE

  setSnapshot = (snapshot: PlaybackState): void => {
    if (this.snapshot === snapshot) return
    this.snapshot = snapshot
    if (snapshot.status === 'playing' && this.pendingPlayIntent !== null) this.pendingPlayStarted = true
    for (const listener of this.listeners) {
      try { listener() } catch {}
    }
  }

  attach(engine: PlaybackEngine): void {
    this.engine = engine
    this.setSnapshot(engine.getState())
    this.setRuntimeStatus('ready')
  }

  detach(engine: PlaybackEngine): void {
    if (this.engine !== engine) return
    this.beginIntent()
    this.pendingPlayIntent = null
    this.engine = null
    this.setSnapshot(DEFAULT_PLAYBACK_STATE)
    this.setRuntimeStatus('initializing')
  }

  add(entries: PlaybackQueueEntry[]): void {
    this.beginIntent()
    this.engine?.add(entries)
  }

  remove(entryId: string): void {
    this.beginIntent()
    if (entryId === this.snapshot.activeEntryId) this.pendingPlayIntent = null
    this.engine?.remove(entryId)
  }

  replace(entries: PlaybackQueueEntry[]): void {
    this.beginIntent()
    this.pendingPlayIntent = null
    this.engine?.replace(entries)
  }

  reorder(entryIds: string[]): void {
    this.beginIntent()
    this.engine?.reorder(entryIds)
  }

  clear(): void {
    this.beginIntent()
    this.pendingPlayIntent = null
    this.engine?.clear()
  }

  select(entryId: string): void {
    this.beginIntent()
    this.pendingPlayIntent = null
    this.engine?.select(entryId)
  }

  play(): Promise<void> {
    this.pendingPlayIntent = this.beginIntent()
    this.pendingPlayStarted = false
    return this.engine?.play() ?? Promise.resolve()
  }

  restart(): Promise<void> {
    this.beginIntent()
    this.pendingPlayIntent = null
    return this.engine?.restart() ?? Promise.resolve()
  }

  pause(): void {
    this.beginIntent()
    this.pendingPlayIntent = null
    this.engine?.pause()
  }

  next(): Promise<void> {
    this.beginIntent()
    this.pendingPlayIntent = null
    return this.engine?.next() ?? Promise.resolve()
  }

  previous(): Promise<void> {
    this.beginIntent()
    if (adjacentQueueEntryId(this.snapshot.queue, this.snapshot.activeEntryId, -1)) this.pendingPlayIntent = null
    return this.engine?.previous() ?? Promise.resolve()
  }

  seek(positionSeconds: number): void {
    this.beginIntent()
    this.engine?.seek(positionSeconds)
  }

  setVolume(volume: number): void {
    this.engine?.setVolume(volume)
  }

  setMuted(muted: boolean): void {
    this.engine?.setMuted(muted)
  }
}