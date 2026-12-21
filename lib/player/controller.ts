import { DEFAULT_PLAYBACK_STATE } from './types'
import type { PlaybackQueueEntry, PlaybackState } from './types'
import type { PlaybackEngine } from './engine'

export class PlaybackController {
  private snapshot = DEFAULT_PLAYBACK_STATE
  private engine: PlaybackEngine | null = null
  private readonly listeners = new Set<() => void>()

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
  }

  detach(engine: PlaybackEngine): void {
    if (this.engine !== engine) return
    this.engine = null
    this.setSnapshot(DEFAULT_PLAYBACK_STATE)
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