import { describe, expect, it, vi } from 'vitest'
import { createPlaybackSelection, PlaybackController } from '../lib/player/controller'
import { PlaybackEngine } from '../lib/player/engine'
import { HtmlAudioAdapter } from '../lib/player/html-audio-adapter'
import { createDevToneQueue, createDevToneSources } from '../lib/player/dev-tones'
import type { PlaybackMediaPort, PlaybackQueueEntry, PlaybackSource } from '../lib/player/types'

class FakeAudio {
  readonly listeners = new Map<string, Set<EventListener>>()
  src = ''
  currentSrc = ''
  currentTime = 0
  readyState = 1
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
  it('applies only the latest deferred seek after metadata and suppresses earlier progress', () => {
    const audio = new FakeAudio()
    audio.readyState = 0
    const events: string[] = []
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, event => { events.push(event.type) })
    adapter.setSource({ url: 'https://app.test/one.wav' }, { entryId: 'entry-1', sessionId: 1 })
    adapter.seek(1)
    adapter.seek(2)
    audio.emit('timeupdate')
    expect(audio.currentTime).toBe(0)
    expect(events).toEqual([])
    audio.readyState = 1
    audio.emit('loadedmetadata')
    expect(audio.currentTime).toBe(2)
    expect(events).toEqual(['time'])
    adapter.dispose()
  })

  it('discards deferred seeks when sources change', () => {
    const audio = new FakeAudio()
    audio.readyState = 0
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, () => {})
    adapter.setSource({ url: 'https://app.test/one.wav' }, { entryId: 'entry-1', sessionId: 1 })
    adapter.seek(2)
    adapter.setSource({ url: 'https://app.test/two.wav' }, { entryId: 'entry-2', sessionId: 2 })
    audio.readyState = 1
    audio.emit('loadedmetadata')
    expect(audio.currentTime).toBe(0)
    adapter.dispose()
  })

  it('does not expose media URLs in diagnostics or handler failures', () => {
    vi.stubEnv('NODE_ENV', 'development')
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
    const audio = new FakeAudio()
    const errors: unknown[] = []
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, () => { throw new Error('https://secret.test/audio?token=private') }, error => errors.push(error))
    adapter.setSource({ url: 'https://secret.test/audio?token=private' }, { entryId: 'untrusted-private-identifier', sessionId: 1 })
    audio.currentSrc = 'https://other.test/audio?token=private'
    audio.emit('playing')
    audio.currentSrc = audio.src
    audio.emit('playing')
    expect(JSON.stringify(debug.mock.calls)).not.toContain('secret.test')
    expect(JSON.stringify(debug.mock.calls)).not.toContain('other.test')
    expect(JSON.stringify(debug.mock.calls)).not.toContain('untrusted-private-identifier')
    expect(JSON.stringify(debug.mock.calls)).not.toContain('token=private')
    expect(String(errors[0])).not.toContain('secret.test')
    adapter.dispose()
    debug.mockRestore()
    vi.unstubAllEnvs()
  })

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
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
    const audio = new FakeAudio()
    const events: string[] = []
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, event => {
  events.push(event.type)
})
    const firstSession = { entryId: 'entry-1', sessionId: 1 }
    const secondSession = { entryId: 'entry-2', sessionId: 2 }

    adapter.setSource({ url: 'https://app.test/one.wav' }, firstSession)
    const delayedEvent = new Event('playing')
    Object.defineProperty(delayedEvent, 'timeStamp', { value: 99 })

    adapter.setSource({ url: 'https://app.test/two.wav' }, secondSession)
    audio.dispatch('playing', delayedEvent)

    expect(audio.currentSrc).toBe('https://app.test/two.wav')
    expect(events).toEqual([])
    adapter.dispose()
    clock.mockRestore()
  })

  it('accepts a current event with the same timestamp as listener binding', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
    const audio = new FakeAudio()
    const events: string[] = []
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, event => { events.push(event.type) })
    adapter.setSource({ url: 'https://app.test/one.wav' }, { entryId: 'entry-1', sessionId: 1 })
    const event = new Event('playing')
    Object.defineProperty(event, 'timeStamp', { value: 100 })
    audio.dispatch('playing', event)
    expect(events).toEqual(['playing'])
    adapter.dispose()
    clock.mockRestore()
  })

  it('ignores a delayed pause after rebinding the same URL while playing, but accepts a real pause', () => {
    const audio = new FakeAudio()
    const events: Array<{ type: string, sessionId: number }> = []
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, (event, session) => {
      events.push({ type: event.type, sessionId: session.sessionId })
    })
    for (const [entryId, sessionId] of [['first', 1], ['first', 2], ['duplicate', 3]] as const) {
      adapter.setSource({ url: 'blob:https://app.test/tone' }, { entryId, sessionId })
      audio.paused = false
      audio.emit('pause')
    }
    expect(events).toEqual([])
    audio.paused = true
    audio.emit('pause')
    expect(events).toEqual([{ type: 'paused', sessionId: 3 }])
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
    audio.ended = true
    audio.emit('ended')
    audio.emit('error')

    expect(events).toEqual(['loading', 'waiting', 'playing', 'time:1.5:3', 'paused', 'ended', 'error'])
    adapter.dispose()
  })

  it('controls seek, volume, and mute on the persistent element', () => {
    const audio = new FakeAudio()
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, () => {})

    adapter.setSource({ url: 'https://app.test/one.wav' }, { entryId: 'entry-1', sessionId: 1 })
    adapter.seek(2)
    adapter.setVolume(2)
    adapter.setMuted(true)

    expect(audio.currentTime).toBe(2)
    expect(audio.volume).toBe(1)
    expect(audio.muted).toBe(true)
    adapter.dispose()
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
    expect(handlerErrors[0]).toMatchObject({ message: 'Playback event handling failed' })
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
  it('navigates mixed queues, restarts the first tone, and replays duplicate tones without Archive requests', async () => {
    let urlCount = 0
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:https://app.test/tone-${++urlCount}`)
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('window', { location: { origin: 'https://app.test' } })
    const sources = createDevToneSources()
    const audio = new FakeAudio()
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, () => {})
    const engine = new PlaybackEngine({ media: adapter, resolver: sources.resolver, sourcePolicy: sources.sourcePolicy })
    try {
      const tone = createDevToneQueue()[0]
      const archive = { ...tone, entryId: 'archive', recordingId: 'archive-recording', trackId: 'archive-track' }
      const duplicate = { ...tone, entryId: 'duplicate' }
      engine.replace([tone, archive, duplicate])
      await engine.play()
      engine.seek(2)
      await engine.previous()
      expect(engine.getState()).toMatchObject({ activeEntryId: tone.entryId, status: 'playing', positionSeconds: 0 })
      await engine.next()
      expect(engine.getState()).toMatchObject({ activeEntryId: archive.entryId, status: 'error', error: 'Playback is unavailable' })
      expect(audio.src).toBe('')
      expect(audio.playCalls).toBe(1)
      await engine.next()
      expect(engine.getState()).toMatchObject({ activeEntryId: duplicate.entryId, status: 'playing', error: null })
      expect(audio.playCalls).toBe(2)
      await engine.next()
      expect(engine.getState().status).toBe('ended')
      await engine.play()
      expect(engine.getState()).toMatchObject({ activeEntryId: tone.entryId, status: 'playing' })
      expect(audio.playCalls).toBe(3)
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      engine.dispose()
      adapter.dispose()
      sources.dispose()
      createUrl.mockRestore()
      revokeUrl.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it('ignores a post-rebind ended event while the replacement element is not ended', async () => {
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
    engine.replace([entry('first'), entry('second'), entry('third')])
    await engine.play()
    await engine.next()
    const delayed = new Event('ended')
    Object.defineProperty(delayed, 'timeStamp', { value: performance.now() + 1 })
    audio.ended = false
    audio.dispatch('ended', delayed)
    expect(engine.getState()).toMatchObject({ activeEntryId: 'second', status: 'playing' })
    expect(pendingEvents).toHaveLength(0)
    audio.ended = true
    audio.dispatch('ended', delayed)
    await pendingEvents.shift()
    expect(engine.getState()).toMatchObject({ activeEntryId: 'third', status: 'playing' })
    engine.dispose()
    adapter.dispose()
  })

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
      error: 'Playback is unavailable'
    })
    expect(audio.src).toBe('')
    expect(audio.playCalls).toBe(2)

    engine.dispose()
    adapter.dispose()
  })

  it.each(['explicit', 'native'] as const)('clears an unobservable source after %s pause and resumes at the saved position', async kind => {
    const audio = new FakeAudio()
    const engineRef: { current: PlaybackEngine | null } = { current: null }
    const adapter = new HtmlAudioAdapter(audio as unknown as HTMLAudioElement, (event, session) =>
      engineRef.current?.handleMediaEvent(event, session.entryId, session.sessionId))
    const resolve = vi.fn(async () => ({ url: 'https://app.test/synthetic.wav' }))
    const engine = new PlaybackEngine({ media: adapter, resolver: { resolve }, sourcePolicy: { isAuthorized: url => url.origin === 'https://app.test' } })
    engineRef.current = engine
    engine.add([entry('pause-test')])
    await engine.play()
    engine.seek(2)
    if (kind === 'explicit') engine.pause()
    else audio.emit('pause')
    expect(audio.src).toBe('')
    expect(engine.getState()).toMatchObject({ status: 'paused', positionSeconds: 2, error: null })
    audio.emit('error')
    expect(resolve).toHaveBeenCalledTimes(1)
    await engine.play()
    expect(resolve).toHaveBeenCalledTimes(2)
    expect(engine.getState()).toMatchObject({ status: 'playing', positionSeconds: 2, error: null })
    expect(audio.currentTime).toBe(2)
    engine.dispose()
    adapter.dispose()
  })

  it.each(['pause', 'end'] as const)('clears stale error text when leaving error via %s', async operation => {
    const engine = new PlaybackEngine({ media: noopMedia() })
    engine.add([entry('failed')])
    await engine.play()
    expect(engine.getState()).toMatchObject({ status: 'error', error: 'Playback is unavailable' })
    if (operation === 'pause') engine.pause()
    else await engine.next()
    expect(engine.getState()).toMatchObject({ status: operation === 'pause' ? 'paused' : 'ended', error: null })
    engine.dispose()
  })

  it.each(['media error', 'rejected play'] as const)('resolves a fresh source after a %s only on explicit play', async failure => {
    const media = {
      ...noopMedia(),
      source: null as PlaybackSource | null,
      setSource(source: PlaybackSource | null) { this.source = source },
      play: vi.fn().mockResolvedValue(undefined)
    }
    const resolve = vi.fn(async () => ({ url: 'https://app.test/track.mp3' }))
    const engine = new PlaybackEngine({
      media,
      resolver: { resolve },
      sourcePolicy: { isAuthorized: url => url.origin === 'https://app.test' }
    })
    engine.add([entry('retry')])
    if (failure === 'rejected play') media.play.mockRejectedValueOnce(new Error('play failed'))
    await engine.play()
    if (failure === 'media error') {
      const sessionId = engine.getMediaSessionId()
      expect(sessionId).not.toBeNull()
      await engine.handleMediaEvent({ type: 'error', message: 'failed' }, 'retry', sessionId!)
    }

    expect(engine.getState().status).toBe('error')
    expect(media.source).toBeNull()
    expect(resolve).toHaveBeenCalledTimes(1)
    await engine.play()
    expect(resolve).toHaveBeenCalledTimes(2)
    expect(engine.getState().status).toBe('playing')
    engine.dispose()
  })
})

describe('playback external store', () => {
  it('caches derived selections by snapshot and equality across selector and hydration changes', () => {
    const controller = new PlaybackController()
    const server = controller.getServerSnapshot()
    const equal = (left: { count: number }, right: { count: number }) => left.count === right.count
    const selector = vi.fn((state: typeof server) => ({ count: state.queue.length }))
    const select = createPlaybackSelection(selector, equal, () => null)
    const first = select(server)
    expect(select(server)).toBe(first)
    expect(selector).toHaveBeenCalledTimes(1)
    expect(select({ ...server, volume: 0.5 })).toBe(first)
    const reselected = createPlaybackSelection((state: typeof server) => ({ count: state.queue.length }), equal, () => ({ value: first }))
    expect(reselected(controller.getSnapshot())).toBe(first)
    const changedInput = createPlaybackSelection((state: typeof server) => ({ count: state.queue.length + 1 }), equal, () => ({ value: first }))
    expect(changedInput(server)).toEqual({ count: 1 })
    expect(changedInput(server)).not.toBe(first)
  })

  it('isolates selector notifications and publishes readiness separately', () => {
    const controller = new PlaybackController()
    const engine = new PlaybackEngine({ media: noopMedia(), onStateChange: controller.setSnapshot })
    const queueListener = vi.fn()
    const positionListener = vi.fn()
    const runtimeListener = vi.fn()
    controller.subscribeSelector(state => state.queue, queueListener)
    controller.subscribeSelector(state => state.positionSeconds, positionListener)
    controller.subscribeRuntime(runtimeListener)
    expect(controller.getRuntimeStatus()).toBe('initializing')
    expect(controller.getServerRuntimeStatus()).toBe('initializing')
    controller.attach(engine)
    expect(controller.getRuntimeStatus()).toBe('ready')
    controller.add([entry('selector')])
    queueListener.mockClear()
    controller.seek(2)
    expect(positionListener).toHaveBeenCalledTimes(1)
    expect(queueListener).not.toHaveBeenCalled()
    controller.detach(engine)
    controller.setRuntimeStatus('error')
    expect(controller.getRuntimeStatus()).toBe('error')
    expect(runtimeListener).toHaveBeenCalledTimes(3)
    expect(controller.getServerRuntimeStatus()).toBe('initializing')
    engine.dispose()
  })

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