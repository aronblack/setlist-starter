import { describe, expect, it } from 'vitest'
import { PlaybackController } from '../lib/player/controller'
import { PlaybackEngine } from '../lib/player/engine'
import { HtmlAudioAdapter } from '../lib/player/html-audio-adapter'
import type { PlaybackMediaPort, PlaybackQueueEntry, PlaybackSource } from '../lib/player/types'

class FakeAudio {
  readonly listeners = new Map<string, Set<EventListener>>()
  src = ''
  currentSrc = ''
  currentTime = 0
  duration = 3
  volume = 1
  muted = false
  paused = true
  ended = false
  loadCalls = 0
  playCalls = 0
  playResult: Promise<void> = Promise.resolve()
  ownerDocument = { baseURI: 'https://app.test/' }

  addEventListener(name: string, listener: EventListener): void {
    const listeners = this.listeners.get(name) ?? new Set<EventListener>()
    listeners.add(listener)
    this.listeners.set(name, listeners)
  }

  removeEventListener(name: string, listener: EventListener): void {
    this.listeners.get(name)?.delete(listener)
  }

  removeAttribute(name: string): void {
    if (name === 'src') this.src = ''
  }

  load(): void {
    this.loadCalls += 1
    this.currentSrc = this.src
  }

  play(): Promise<void> {
    this.playCalls += 1
    return this.playResult
  }

  pause(): void {
    this.paused = true
  }

  emit(name: string): void {
    this.dispatch(name, new Event(name))
  }

  dispatch(name: string, event: Event): void {
    for (const listener of [...(this.listeners.get(name) ?? [])]) listener(event)
  }

  listenerCount(): number {
    return [...this.listeners.values()].reduce((count, listeners) => count + listeners.size, 0)
  }
}

function entry(entryId: string): PlaybackQueueEntry {
  return {
    entryId,
    recordingId: 'recording-1',
    trackId: `track-${entryId}`,
    title: 'Synthetic test track',
    date: null,
    venue: null,
    durationSeconds: 3,
    sourceType: 'Synthetic'
  }
}

function noopMedia(): PlaybackMediaPort {
  return {
    setSource() {},
    async play() {},
    pause() {},
    seek() {},
    setVolume() {},
    setMuted() {}
  }
}

describe('HTML audio adapter', () => {
  it('sets and clears the source while adding and removing native listeners', () => {
    const audio = new FakeAudio()
    const session = { entryId: 'entry-1', sessionId: 1 }
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, () => {})

    adapter.setSource({ url: 'https://app.test/one.wav' }, session)
    expect(audio.src).toBe('https://app.test/one.wav')
    expect(audio.listenerCount()).toBeGreaterThan(0)

    adapter.setSource(null)
    expect(audio.src).toBe('')
    expect(audio.listenerCount()).toBe(0)
    expect(audio.loadCalls).toBe(2)
  })

  it('delivers events with the captured media-session identity', () => {
    const audio = new FakeAudio()
    const events: Array<{ type: string, entryId: string, sessionId: number }> = []
    const session = { entryId: 'entry-1', sessionId: 17 }
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, (event, identity) => {
      events.push({ type: event.type, entryId: identity.entryId, sessionId: identity.sessionId })
    })

    adapter.setSource({ url: 'https://app.test/one.wav' }, session)
    audio.emit('playing')

    expect(events).toEqual([{ type: 'playing', entryId: 'entry-1', sessionId: 17 }])
  })

  it('ignores an event created before rebinding but dispatched afterward', () => {
    const audio = new FakeAudio()
    const events: string[] = []
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, event => {
  events.push(event.type)
})
    const firstSession = { entryId: 'entry-1', sessionId: 1 }
    const secondSession = { entryId: 'entry-2', sessionId: 2 }

    adapter.setSource({ url: 'https://app.test/one.wav' }, firstSession)
    const delayedEvent = new Event('playing')
    Object.defineProperty(delayedEvent, 'timeStamp', { value: performance.now() })

    adapter.setSource({ url: 'https://app.test/two.wav' }, secondSession)
    audio.dispatch('playing', delayedEvent)

    expect(audio.currentSrc).toBe('https://app.test/two.wav')
    expect(events).toEqual([])
    adapter.dispose()
  })

  it('translates native loading, buffering, progress, pause, end, and failure events', () => {
    const audio = new FakeAudio()
    const events: string[] = []
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, event => {
      events.push(event.type === 'time'
        ? `${event.type}:${event.positionSeconds}:${event.durationSeconds}`
        : event.type)
    })
    adapter.setSource({ url: 'https://app.test/one.wav' }, { entryId: 'entry-1', sessionId: 1 })

    audio.emit('loadstart')
    audio.emit('waiting')
    audio.emit('playing')
    audio.currentTime = 1.5
    audio.emit('timeupdate')
    audio.emit('pause')
    audio.emit('ended')
    audio.emit('error')

    expect(events).toEqual(['loading', 'waiting', 'playing', 'time:1.5:3', 'paused', 'ended', 'error'])
    adapter.dispose()
  })

  it('controls seek, volume, and mute on the persistent element', () => {
    const audio = new FakeAudio()
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, () => {})

    adapter.seek(2)
    adapter.setVolume(2)
    adapter.setMuted(true)

    expect(audio.currentTime).toBe(2)
    expect(audio.volume).toBe(1)
    expect(audio.muted).toBe(true)
  })

  it('ignores callbacks from replaced, paused, and disposed source sessions', () => {
    const audio = new FakeAudio()
    const events: string[] = []
    const firstSession = { entryId: 'entry-1', sessionId: 1 }
    const secondSession = { entryId: 'entry-2', sessionId: 2 }
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, event => {
  events.push(event.type)
})

    adapter.setSource({ url: 'https://app.test/one.wav' }, firstSession)
    const staleListener = [...(audio.listeners.get('error') ?? [])][0]
    adapter.setSource({ url: 'https://app.test/two.wav' }, secondSession)
    staleListener?.(new Event('error'))
    audio.currentSrc = 'https://app.test/one.wav'
    audio.emit('error')
    expect(events).toEqual([])

    audio.currentSrc = 'https://app.test/two.wav'
    audio.emit('playing')
    expect(events).toEqual(['playing'])

    const secondListener = [...(audio.listeners.get('playing') ?? [])][0]
    adapter.setSession(null)
    secondListener?.(new Event('playing'))
    expect(audio.listenerCount()).toBe(0)
    expect(events).toEqual(['playing'])

    adapter.setSource({ url: 'https://app.test/three.wav' }, { entryId: 'entry-3', sessionId: 3 })
    const disposedListener = [...(audio.listeners.get('playing') ?? [])][0]
    adapter.dispose()
    disposedListener?.(new Event('playing'))
    expect(audio.listenerCount()).toBe(0)
    expect(audio.src).toBe('')
    expect(events).toEqual(['playing'])
  })

  it('propagates rejected play promises and catches rejected async event handlers', async () => {
    const audio = new FakeAudio()
    const handlerErrors: unknown[] = []
    const adapter = new HtmlAudioAdapter(
      audio as unknown as HTMLAudioElement,
      async () => { throw new Error('event handling failed') },
      error => handlerErrors.push(error)
    )
    adapter.setSource({ url: 'https://app.test/one.wav' }, { entryId: 'entry-1', sessionId: 1 })
    audio.playResult = Promise.reject(new Error('play was rejected'))

    await expect(adapter.play()).rejects.toThrow('play was rejected')
    audio.emit('playing')
    await Promise.resolve()

    expect(handlerErrors).toHaveLength(1)
    expect(handlerErrors[0]).toMatchObject({ message: 'event handling failed' })
    adapter.dispose()
  })

  it('accepts a hostless Blob URL only under an exact injected source policy', async () => {
    const sourceUrl = 'blob:https://app.test/generated-tone'
    const media = {
      ...noopMedia(),
      source: null as PlaybackSource | null,
      setSource(source: PlaybackSource | null) { this.source = source }
    }
    const entryValue = entry('dev-tone')
    const engine = new PlaybackEngine({
      media,
      resolver: { resolve: async () => ({ url: sourceUrl }) },
      sourcePolicy: {
        isAuthorized: (url, candidate) => url.href === sourceUrl && candidate.entryId === entryValue.entryId
      }
    })
    engine.add([entryValue])
    await engine.play()

    expect(engine.getState().status).toBe('playing')
    expect(media.source).toEqual({ url: sourceUrl })
  })

  it('continues to reject Blob URLs under the default production policy', async () => {
    const media = {
      ...noopMedia(),
      source: null as PlaybackSource | null,
      setSource(source: PlaybackSource | null) { this.source = source }
    }
    const engine = new PlaybackEngine({
      media,
      resolver: { resolve: async () => ({ url: 'blob:https://app.test/generated-tone' }) }
    })
    engine.add([entry('unauthorized-blob')])
    await engine.play()

    expect(engine.getState().status).toBe('error')
    expect(media.source).toBeNull()
  })
})

describe('HTML audio playback integration', () => {
  it('advances through three tracks when native pause precedes ended at natural completion', async () => {
    const audio = new FakeAudio()
    const pendingEvents: Promise<void>[] = []
    const engineRef: { current: PlaybackEngine | null } = { current: null }
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, (event, session) => {
      const pending = engineRef.current?.handleMediaEvent(event, session.entryId, session.sessionId) ?? Promise.resolve()
      pendingEvents.push(pending)
      return pending
    })
    const engine = new PlaybackEngine({
      media: adapter,
      resolver: {
        async resolve(candidate) {
          return { url: `https://app.test/${candidate.trackId}.wav` }
        }
      },
      sourcePolicy: {
        isAuthorized(url) {
          return url.origin === 'https://app.test'
        }
      }
    })
    engineRef.current = engine
    const queue = [entry('entry-1'), entry('entry-2'), entry('entry-3')]

    engine.replace(queue)
    await engine.play()

    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-1', status: 'playing' })
    expect(audio.src).toBe('https://app.test/track-entry-1.wav')
    expect(audio.playCalls).toBe(1)

    for (const [index, expectedEntry] of queue.entries()) {
      audio.ended = true
      audio.emit('pause')
      expect(engine.getState()).toMatchObject({ activeEntryId: expectedEntry.entryId, status: 'playing' })
      const ended = new Event('ended')
      Object.defineProperty(ended, 'timeStamp', { value: performance.now() + 1 })
      audio.dispatch('ended', ended)
      await pendingEvents.shift()

      if (index < queue.length - 1) {
        const nextEntry = queue[index + 1]
        expect(engine.getState()).toMatchObject({ activeEntryId: nextEntry.entryId, status: 'playing' })
        expect(audio.src).toBe(`https://app.test/${nextEntry.trackId}.wav`)
        expect(audio.playCalls).toBe(index + 2)
        audio.ended = false
      } else {
        expect(engine.getState()).toMatchObject({ activeEntryId: expectedEntry.entryId, status: 'ended' })
        expect(audio.src).toBe('')
        expect(audio.playCalls).toBe(queue.length)
      }
    }

    engine.dispose()
    adapter.dispose()
  })

  it('keeps an explicit user pause paused without advancing', async () => {
    const audio = new FakeAudio()
    const pendingEvents: Promise<void>[] = []
    const engineRef: { current: PlaybackEngine | null } = { current: null }
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, (event, session) => {
      const pending = engineRef.current?.handleMediaEvent(event, session.entryId, session.sessionId) ?? Promise.resolve()
      pendingEvents.push(pending)
      return pending
    })
    const engine = new PlaybackEngine({
      media: adapter,
      resolver: { resolve: async candidate => ({ url: `https://app.test/${candidate.trackId}.wav` }) },
      sourcePolicy: { isAuthorized: url => url.origin === 'https://app.test' }
    })
    engineRef.current = engine
    engine.replace([entry('entry-1'), entry('entry-2')])
    await engine.play()

    engine.pause()
    audio.emit('pause')
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-1', status: 'paused' })
    expect(audio.playCalls).toBe(1)
    expect(pendingEvents).toHaveLength(0)

    engine.dispose()
    adapter.dispose()
  })

  it('ignores a delayed ended event after explicit user pause', async () => {
    const audio = new FakeAudio()
    const pendingEvents: Promise<void>[] = []
    const engineRef: { current: PlaybackEngine | null } = { current: null }
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, (event, session) => {
      const pending = engineRef.current?.handleMediaEvent(event, session.entryId, session.sessionId) ?? Promise.resolve()
      pendingEvents.push(pending)
      return pending
    })
    const engine = new PlaybackEngine({
      media: adapter,
      resolver: { resolve: async candidate => ({ url: `https://app.test/${candidate.trackId}.wav` }) },
      sourcePolicy: { isAuthorized: url => url.origin === 'https://app.test' }
    })
    engineRef.current = engine
    engine.replace([entry('entry-1'), entry('entry-2')])
    await engine.play()

    engine.pause()
    audio.ended = true
    audio.emit('ended')

    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-1', status: 'paused' })
    expect(audio.playCalls).toBe(1)
    expect(pendingEvents).toHaveLength(0)

    engine.dispose()
    adapter.dispose()
  })

  it('reports a rejected next-track play without advancing past that entry', async () => {
    const audio = new FakeAudio()
    const pendingEvents: Promise<void>[] = []
    const engineRef: { current: PlaybackEngine | null } = { current: null }
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, (event, session) => {
      const pending = engineRef.current?.handleMediaEvent(event, session.entryId, session.sessionId) ?? Promise.resolve()
      pendingEvents.push(pending)
      return pending
    })
    const engine = new PlaybackEngine({
      media: adapter,
      resolver: { resolve: async candidate => ({ url: `https://app.test/${candidate.trackId}.wav` }) },
      sourcePolicy: { isAuthorized: url => url.origin === 'https://app.test' }
    })
    engineRef.current = engine
    engine.replace([entry('entry-1'), entry('entry-2'), entry('entry-3')])
    await engine.play()
    audio.playResult = Promise.reject(new Error('NotAllowedError'))
    audio.ended = true
    audio.emit('pause')
    audio.emit('ended')
    await pendingEvents.shift()

    expect(engine.getState()).toMatchObject({
      activeEntryId: 'entry-2',
      status: 'error',
      error: 'NotAllowedError'
    })
    expect(audio.src).toBe('https://app.test/track-entry-2.wav')
    expect(audio.playCalls).toBe(2)

    engine.dispose()
    adapter.dispose()
  })
})

describe('playback external store', () => {
  it('keeps stable server snapshots and publishes runtime state without browser globals', () => {
    const controller = new PlaybackController()
    const initialSnapshot = controller.getSnapshot()
    let controllerNotifications = 0
    let engineNotifications = 0
    const unsubscribeController = controller.subscribe(() => { controllerNotifications += 1 })
    const engine = new PlaybackEngine({ media: noopMedia(), onStateChange: controller.setSnapshot })
    const unsubscribeEngine = engine.subscribe(() => { engineNotifications += 1 })

    expect(controller.getSnapshot()).toBe(initialSnapshot)
    expect(controller.getServerSnapshot()).toBe(initialSnapshot)
    expect(controller.getServerSnapshot).toBe(controller.getServerSnapshot)
    controller.attach(engine)
    controller.add([entry('entry-1')])
    expect(controller.getSnapshot().activeEntryId).toBe('entry-1')
    expect(controllerNotifications).toBe(2)
    expect(engineNotifications).toBe(2)

    unsubscribeController()
    unsubscribeEngine()
    engine.dispose()
    controller.detach(engine)
    expect(controller.getSnapshot()).toBe(controller.getServerSnapshot())
  })
})