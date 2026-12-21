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
      source: source?.url ?? null,
      entryId: session?.entryId ?? null,
      sessionId: session?.sessionId ?? null
    })

    this.detachListeners()
    this.sourceGeneration += 1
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
    if (!this.disposed && Number.isFinite(positionSeconds) && positionSeconds >= 0) {
      this.audio.currentTime = positionSeconds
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
        if (event.timeStamp <= listenersBoundAt) {
          diagnose('native event ignored: timestamp predates binding', { name, eventTimeStamp: event.timeStamp })
          return
        }
        if (!this.isCurrent(sourceUrl, sourceGeneration, session)) {
          diagnose('native event ignored: stale binding', { name, entryId: session.entryId, sessionId: session.sessionId })
          return
        }

        const currentSource = this.audio.currentSrc
        if (currentSource && this.normalizeUrl(currentSource) !== sourceUrl) {
          diagnose('native event ignored: source mismatch', { name, expectedSource: sourceUrl, currentSource })
          return
        }

        if (name === 'pause') {
          diagnose('native pause observed', {
            entryId: session.entryId,
            sessionId: session.sessionId,
            ended: this.audio.ended,
            paused: this.audio.paused,
            currentTime: this.audio.currentTime,
            duration: this.audio.duration
          })
        }

        const translatedEvent = this.translateEvent(name)
        if (!translatedEvent) {
          diagnose('native pause ignored at natural end', {
            entryId: session.entryId,
            sessionId: session.sessionId,
            ended: this.audio.ended,
            currentTime: this.audio.currentTime,
            duration: this.audio.duration
          })
          return
        }

        diagnose('native event forwarded', { name, entryId: session.entryId, sessionId: session.sessionId })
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
    if (name === 'pause') return this.audio.ended ? null : { type: 'paused' }
    if (name === 'ended') return { type: 'ended' }
    if (name === 'error') return { type: 'error', message: 'Audio playback failed' }
    return {
      type: 'time',
      positionSeconds: this.audio.currentTime,
      durationSeconds: Number.isFinite(this.audio.duration) ? this.audio.duration : null
    }
  }

  private dispatch(event: PlaybackEvent, session: PlaybackMediaSession): void {
    try {
      void Promise.resolve(this.onEvent(event, session)).catch(error => this.onHandlerError(error))
    } catch (error) {
      this.onHandlerError(error)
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

  private detachListeners(): void {
    for (const { name, listener } of this.listeners) {
      this.audio.removeEventListener(name, listener)
    }
    this.listeners = []
  }
}