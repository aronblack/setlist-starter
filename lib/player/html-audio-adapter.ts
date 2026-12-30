import type { PlaybackEvent, PlaybackMediaPort, PlaybackMediaSession, PlaybackSource } from './types'

export type PlaybackMediaEventHandler = (event: PlaybackEvent, session: PlaybackMediaSession) => Promise<void> | void

type ListenerBinding = {
  name: string
  listener: EventListener
}

function diagnose(message: string, detail: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'development') {
    console.debug(`[playback] ${message}`, detail)
  }
}

const MEDIA_EVENTS = [
  'loadstart',
  'waiting',
  'stalled',
  'playing',
  'pause',
  'ended',
  'timeupdate',
  'durationchange',
  'loadedmetadata',
  'error'
]

export class HtmlAudioAdapter implements PlaybackMediaPort {
  private readonly audio: HTMLAudioElement
  private readonly onEvent: PlaybackMediaEventHandler
  private readonly onHandlerError: (error: unknown) => void
  private sourceUrl: string | null = null
  private sourceGeneration = 0
  private session: PlaybackMediaSession | null = null
  private listeners: ListenerBinding[] = []
  private disposed = false
  private pendingSeek: { generation: number, position: number } | null = null
  private previousCurrentSource = ''
  private previousAssignedSource = ''
  private staleCurrentSource = ''

  constructor(
    audio: HTMLAudioElement,
    onEvent: PlaybackMediaEventHandler,
    onHandlerError: (error: unknown) => void = () => {}
  ) {
    this.audio = audio
    this.onEvent = onEvent
    this.onHandlerError = onHandlerError
  }

  setSource(source: PlaybackSource | null, session?: PlaybackMediaSession): void {
    if (this.disposed) return

    diagnose('source transition', {
      hasSource: Boolean(source)
    })

    this.detachListeners()
    this.sourceGeneration += 1
    this.pendingSeek = null
    const currentSource = this.normalizeUrl(this.audio.currentSrc)
    if (this.audio.currentSrc) this.previousCurrentSource = currentSource
    if (this.sourceUrl) this.previousAssignedSource = this.normalizeUrl(this.sourceUrl)
    this.staleCurrentSource = source && this.previousAssignedSource !== this.normalizeUrl(source.url) && this.previousCurrentSource !== this.normalizeUrl(source.url)
      ? this.previousCurrentSource : ''
    this.session = source ? session ?? null : null
    this.sourceUrl = source?.url ?? null

    if (source) {
      this.audio.src = source.url
      this.bindListeners()
    } else {
      this.audio.removeAttribute('src')
    }

    this.audio.load()
  }

  setSession(session: PlaybackMediaSession | null): void {
    if (this.disposed || this.session === session) return
    this.detachListeners()
    this.session = session
    this.bindListeners()
  }

  play(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('Audio adapter is disposed'))
    return this.audio.play()
  }

  pause(): void {
    if (!this.disposed) this.audio.pause()
  }

  seek(positionSeconds: number): void {
    if (!this.disposed && this.sourceUrl && Number.isFinite(positionSeconds) && positionSeconds >= 0) {
      if (this.audio.readyState < 1) {
        this.pendingSeek = { generation: this.sourceGeneration, position: positionSeconds }
      } else {
        this.pendingSeek = null
        try {
          this.audio.currentTime = positionSeconds
        } catch {
          if (this.session) this.dispatch({ type: 'error', message: 'Audio playback failed' }, this.session)
        }
      }
    }
  }

  setVolume(volume: number): void {
    if (!this.disposed && Number.isFinite(volume)) {
      this.audio.volume = Math.max(0, Math.min(1, volume))
    }
  }

  setMuted(muted: boolean): void {
    if (!this.disposed) this.audio.muted = muted
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.detachListeners()
    this.session = null
    this.sourceUrl = null
    this.sourceGeneration += 1
    this.pendingSeek = null
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
  }

  private bindListeners(): void {
    if (!this.sourceUrl || !this.session || this.disposed) return

    const sourceUrl = this.sourceUrl
    const sourceGeneration = this.sourceGeneration
    const session = this.session
    const listenersBoundAt = performance.now()
    this.listeners = MEDIA_EVENTS.map(name => {
      const listener: EventListener = event => {
        if (event.timeStamp < listenersBoundAt) {
          diagnose('native event ignored: timestamp predates binding', { name, eventTimeStamp: event.timeStamp })
          return
        }
        if (!this.isCurrent(sourceUrl, sourceGeneration, session)) {
          diagnose('native event ignored: stale binding', { name })
          return
        }

        const currentSource = this.audio.currentSrc
        const archiveSource = sourceUrl.startsWith('https://archive.org/download/')
        const normalizedCurrent = currentSource ? this.normalizeUrl(currentSource) : ''
        if (this.staleCurrentSource && (!normalizedCurrent || normalizedCurrent === this.staleCurrentSource)) return
        if (this.normalizeUrl(this.audio.src) !== sourceUrl ||
          (normalizedCurrent && (archiveSource ? !this.isArchiveDeliveryUrl(normalizedCurrent) : normalizedCurrent !== sourceUrl))) {
          diagnose('native event ignored: source mismatch', { name })
          return
        }
        if (normalizedCurrent && normalizedCurrent !== this.staleCurrentSource) this.staleCurrentSource = ''

        if (this.pendingSeek?.generation === sourceGeneration) {
          if (this.audio.readyState >= 1) {
            const position = this.pendingSeek.position
            this.pendingSeek = null
            try {
              this.audio.currentTime = position
            } catch {
              this.dispatch({ type: 'error', message: 'Audio playback failed' }, session)
              return
            }
          } else if (name === 'timeupdate' || name === 'durationchange' || name === 'loadedmetadata') {
            return
          }
        }

        if (name === 'pause') {
          diagnose('native pause observed', {
            ended: this.audio.ended,
            paused: this.audio.paused,
            currentTime: this.audio.currentTime,
            duration: this.audio.duration
          })
        }

        const translatedEvent = this.translateEvent(name)
        if (!translatedEvent) {
          diagnose('native event ignored: inconsistent media state', {
            name,
            ended: this.audio.ended,
            currentTime: this.audio.currentTime,
            duration: this.audio.duration
          })
          return
        }

        diagnose('native event forwarded', { name })
        this.dispatch(translatedEvent, session)
      }
      this.audio.addEventListener(name, listener)
      return { name, listener }
    })
  }

  private translateEvent(name: string): PlaybackEvent | null {
    if (name === 'loadstart') return { type: 'loading' }
    if (name === 'waiting' || name === 'stalled') return { type: 'waiting' }
    if (name === 'playing') return { type: 'playing' }
    if (name === 'pause') return this.audio.ended || !this.audio.paused ? null : { type: 'paused' }
    if (name === 'ended') return this.audio.ended ? { type: 'ended' } : null
    if (name === 'error') return this.audio.error ? { type: 'error', message: 'Audio playback failed' } : null
    return {
      type: 'time',
      positionSeconds: this.audio.currentTime,
      durationSeconds: Number.isFinite(this.audio.duration) ? this.audio.duration : null
    }
  }

  private dispatch(event: PlaybackEvent, session: PlaybackMediaSession): void {
    try {
      void Promise.resolve(this.onEvent(event, session)).catch(() => this.onHandlerError(new Error('Playback event handling failed')))
    } catch {
      this.onHandlerError(new Error('Playback event handling failed'))
    }
  }

  private isCurrent(sourceUrl: string, sourceGeneration: number, session: PlaybackMediaSession): boolean {
    return !this.disposed && this.sourceGeneration === sourceGeneration &&
      this.sourceUrl === sourceUrl && this.session === session
  }

  private normalizeUrl(value: string): string {
    try {
      return new URL(value, this.audio.ownerDocument?.baseURI).href
    } catch {
      return value
    }
  }

  private isArchiveDeliveryUrl(value: string): boolean {
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        (url.hostname === 'archive.org' || url.hostname.endsWith('.archive.org'))
    } catch {
      return false
    }
  }

  private detachListeners(): void {
    for (const { name, listener } of this.listeners) {
      this.audio.removeEventListener(name, listener)
    }
    this.listeners = []
  }
}