import { DEFAULT_PLAYBACK_STATE } from './types'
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
    this.engine = null
    this.setSnapshot(DEFAULT_PLAYBACK_STATE)
    this.setRuntimeStatus('initializing')
  }

  add(entries: PlaybackQueueEntry[]): void {
    this.engine?.add(entries)
  }

  remove(entryId: string): void {
    this.engine?.remove(entryId)
  }

  replace(entries: PlaybackQueueEntry[]): void {
    this.engine?.replace(entries)
  }

  reorder(entryIds: string[]): void {
    this.engine?.reorder(entryIds)
  }

  clear(): void {
    this.engine?.clear()
  }

  select(entryId: string): void {
    this.engine?.select(entryId)
  }

  play(): Promise<void> {
    return this.engine?.play() ?? Promise.resolve()
  }

  restart(): Promise<void> {
    return this.engine?.restart() ?? Promise.resolve()
  }

  pause(): void {
    this.engine?.pause()
  }

  next(): Promise<void> {
    return this.engine?.next() ?? Promise.resolve()
  }

  previous(): Promise<void> {
    return this.engine?.previous() ?? Promise.resolve()
  }

  seek(positionSeconds: number): void {
    this.engine?.seek(positionSeconds)
  }

  setVolume(volume: number): void {
    this.engine?.setVolume(volume)
  }

  setMuted(muted: boolean): void {
    this.engine?.setMuted(muted)
  }
}