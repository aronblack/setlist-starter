import { describe, expect, it, vi } from 'vitest'
import { PlaybackEngine } from '../lib/player/engine'
import { adjacentQueueEntryId, addQueueEntries, entryAfterRemoval, removeQueueEntry, reorderQueue, replaceQueue } from '../lib/player/queue'
import { parsePlaybackSnapshot, PLAYER_STORAGE_KEY, restorePlaybackSnapshot, serializePlaybackSnapshot } from '../lib/player/persistence'
import { type PlaybackMediaPort, type PlaybackQueueEntry, type PlaybackSource, type PlaybackSourcePolicy, type PlaybackState } from '../lib/player/types'

function entry(entryId: string, trackId = 'track-1', durationSeconds: number | null = 120): PlaybackQueueEntry {
  return {
    entryId,
    recordingId: 'show-1',
    trackId,
    title: 'Test track',
    date: '1977-05-08',
    venue: 'Test venue',
    durationSeconds,
    sourceType: 'Audience'
  }
}

class FakeMedia implements PlaybackMediaPort {
  source: PlaybackSource | null = null
  sourceCalls: Array<PlaybackSource | null> = []
  paused = true
  position = 0
  volume = 1
  muted = false
  playError: Error | null = null
  playGates: Array<Promise<void>> = []
  playStarted = deferred<void>()
  playCalls = 0

  setSource(source: PlaybackSource | null) {
    this.source = source
    this.sourceCalls.push(source)
  }
  async play() {
    this.playCalls += 1
    this.playStarted.resolve(undefined)
    const gate = this.playGates.shift()
    if (gate) await gate
    if (this.playError) throw this.playError
    this.paused = false
  }
  pause() { this.paused = true }
  seek(positionSeconds: number) { this.position = positionSeconds }
  setVolume(volume: number) { this.volume = volume }
  setMuted(muted: boolean) { this.muted = muted }
}

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  const reads: string[] = []
  const writes: string[] = []
  return {
    getItem(key: string) {
      reads.push(key)
      return values.get(key) ?? null
    },
    setItem(key: string, next: string) {
      writes.push(key)
      values.set(key, next)
    },
    value: (key: string) => values.get(key) ?? null,
    reads: () => reads,
    writes: () => writes
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const allowTestMockSources: PlaybackSourcePolicy = {
  isAuthorized(url) {
    return url.protocol === 'mock:' && url.hostname.length > 0 && url.hostname !== 'untrusted'
  }
}

function entries(count: number): PlaybackQueueEntry[] {
  return Array.from({ length: count }, (_, index) => entry(`entry-${index}`))
}

describe('identity playback queue', () => {
  it.each(['resolve', 'reject'])('settles cancelled resolution and ignores late %s', async outcome => {
    const pending = deferred<PlaybackSource>()
    const media = new FakeMedia()
    const engine = new PlaybackEngine({ media, sourcePolicy: allowTestMockSources, resolver: {
      resolve: item => item.entryId === 'first' ? pending.promise : Promise.resolve({ url: 'mock://second' })
    } })
    engine.replace([entry('first'), entry('second')])
    const first = engine.play()
    await Promise.resolve()
    engine.select('second')
    await first
    await engine.play()
    if (outcome === 'resolve') pending.resolve({ url: 'mock://first' })
    else pending.reject(new Error('late resolver failure'))
    await Promise.resolve()
    expect(engine.getState()).toMatchObject({ activeEntryId: 'second', status: 'playing', error: null })
    expect(media.source).toEqual({ url: 'mock://second' })
    expect(media.playCalls).toBe(1)
  })

  it('times out a stalled resolver, aborts it, and ignores a late rejection', async () => {
    vi.useFakeTimers()
    try {
      const pending = deferred<PlaybackSource>()
      const media = new FakeMedia()
      let resolverSignal: AbortSignal | undefined
      const engine = new PlaybackEngine({ media, sourcePolicy: allowTestMockSources, resolver: {
        resolve: (item, signal) => {
          if (item.entryId === 'second') return Promise.resolve({ url: 'mock://second' })
          resolverSignal = signal
          return pending.promise
        }
      } })
      engine.replace([entry('first')])
      const playing = engine.play()
      await vi.advanceTimersByTimeAsync(10_000)
      await playing
      expect(resolverSignal?.aborted).toBe(true)
      expect(engine.getState()).toMatchObject({ status: 'error', error: 'Playback is unavailable' })
      engine.replace([entry('second')])
      await engine.play()
      pending.reject(new Error('late resolver failure'))
      await Promise.resolve()
      expect(engine.getState()).toMatchObject({ activeEntryId: 'second', status: 'playing' })
      engine.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['pause', 'clear', 'dispose'] as const)('settles an ignored abort after %s before the resolver finishes', async operation => {
    const pending = deferred<PlaybackSource>()
    const media = new FakeMedia()
    const engine = new PlaybackEngine({ media, sourcePolicy: allowTestMockSources, resolver: { resolve: () => pending.promise } })
    engine.replace([entry('first')])
    const play = engine.play()
    if (operation === 'pause') engine.pause()
    else if (operation === 'clear') engine.clear()
    else engine.dispose()
    await play
    pending.reject(new Error('late resolver failure'))
    await Promise.resolve()
    expect(media.source).toBeNull()
    expect(media.playCalls).toBe(0)
    if (operation === 'pause') expect(engine.getState()).toMatchObject({ status: 'paused', error: null })
    if (operation === 'clear') expect(engine.getState()).toMatchObject({ status: 'idle', error: null })
  })

  it('handles a resolver that synchronously cancels and throws', async () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({ media, resolver: { resolve: () => {
      engine.pause()
      throw new Error('synchronous resolver failure')
    } } })
    engine.replace([entry('first')])
    await engine.play()
    expect(engine.getState()).toMatchObject({ status: 'paused', error: null })
    expect(media.source).toBeNull()
    expect(media.playCalls).toBe(0)
  })

  it('supports duplicate tracks as distinct queue entries and all queue operations', () => {
    const first = entry('entry-1')
    const duplicate = entry('entry-2')
    const third = entry('entry-3', 'track-2')
    const queue = addQueueEntries([], [first, duplicate, third])

    expect(queue.map(item => item.trackId)).toEqual(['track-1', 'track-1', 'track-2'])
    expect(queue.map(item => item.entryId)).toEqual(['entry-1', 'entry-2', 'entry-3'])
    expect(reorderQueue(queue, ['entry-3', 'entry-1', 'entry-2'])).toEqual([third, first, duplicate])
    expect(reorderQueue(queue, ['entry-3'])).toBe(queue)
    expect(removeQueueEntry(queue, 'entry-2')).toEqual([first, third])
    expect(replaceQueue([third])).toEqual([third])
    expect(adjacentQueueEntryId(queue, 'entry-2', 1)).toBe('entry-3')
    expect(adjacentQueueEntryId(queue, 'entry-1', -1)).toBeNull()
    expect(entryAfterRemoval(queue, 'entry-2', 'entry-2')).toBe('entry-3')
    expect(entryAfterRemoval(queue, 'entry-3', 'entry-3')).toBe('entry-2')
    expect(() => addQueueEntries(queue, [first])).toThrow('Queue entry IDs must be unique')
    const urlEntry = entry('url-entry')
    Reflect.set(urlEntry, 'url', 'https://example.test/audio')
    const entryWithExtra = entry('extra-entry')
    Reflect.set(entryWithExtra, 'extra', 'ignored runtime data')
    expect(() => addQueueEntries([], [urlEntry])).toThrow('must not contain media URLs')
    expect(addQueueEntries([], [entryWithExtra])).toEqual([entry('extra-entry')])
  })

  it('enforces the shared 500-entry limit without truncating or replacing existing queues', () => {
    const queue499 = entries(499)
    const queue500 = [...queue499, entry('entry-499')]
    const queue501 = [...queue500, entry('entry-500')]

    expect(addQueueEntries(queue499, [entry('entry-499')])).toHaveLength(500)
    expect(() => addQueueEntries(queue500, [entry('entry-500')])).toThrow('cannot exceed 500 entries')
    expect(replaceQueue(queue500)).toHaveLength(500)
    expect(() => replaceQueue(queue501)).toThrow('cannot exceed 500 entries')

    const engine = new PlaybackEngine({ media: new FakeMedia() })
    engine.replace(queue499)
    expect(() => engine.add([entry('entry-499'), entry('entry-500')])).toThrow('cannot exceed 500 entries')
    expect(engine.getState().queue).toHaveLength(499)
    expect(() => engine.replace(queue501)).toThrow('cannot exceed 500 entries')
    expect(engine.getState().queue).toHaveLength(499)

    const snapshot = (queue: PlaybackQueueEntry[]) => ({
      version: 1,
      queue,
      activeEntryId: null,
      positionSeconds: 0,
      volume: 1,
      muted: false
    })
    expect(parsePlaybackSnapshot(snapshot(queue499))?.queue).toHaveLength(499)
    expect(parsePlaybackSnapshot(snapshot(queue500))?.queue).toHaveLength(500)
    expect(parsePlaybackSnapshot(snapshot(queue501))).toBeNull()
    expect(restorePlaybackSnapshot(snapshot(queue499))?.queue).toHaveLength(499)
    expect(restorePlaybackSnapshot(snapshot(queue500))?.queue).toHaveLength(500)
    expect(restorePlaybackSnapshot(snapshot(queue501))).toBeNull()
  })
})

describe('playback persistence', () => {
  it('round-trips accepted blank optional metadata as null', () => {
    const storage = memoryStorage()
    const engine = new PlaybackEngine({ media: new FakeMedia(), storage })
    engine.add([{ ...entry('entry-1'), date: '', venue: '  ', sourceType: '\t' }])

    expect(engine.getState().queue[0]).toMatchObject({ date: null, venue: null, sourceType: null })
    const saved = storage.value(PLAYER_STORAGE_KEY)
    expect(saved).not.toBeNull()
    expect(restorePlaybackSnapshot(JSON.parse(saved!))?.queue[0]).toMatchObject({ date: null, venue: null, sourceType: null })
  })

  it('serializes queue identity and preferences but restores paused', () => {
    const state: PlaybackState = {
      queue: [entry('entry-1')],
      activeEntryId: 'entry-1',
      status: 'playing',
      positionSeconds: 42,
      durationSeconds: 120,
      volume: 0.6,
      muted: true,
      error: null
    }
    const saved = serializePlaybackSnapshot(state)
    const parsed = JSON.parse(saved) as Record<string, unknown>
    const restored = restorePlaybackSnapshot(parsed)

    expect(parsed.version).toBe(1)
    expect(saved).not.toContain('url')
    expect(restored).toMatchObject({
      activeEntryId: 'entry-1',
      positionSeconds: 42,
      volume: 0.6,
      muted: true,
      status: 'paused',
      durationSeconds: 120
    })
  })

  it('rejects malformed, outdated, duplicate-ID and URL-bearing snapshots', () => {
    const valid = {
      version: 1,
      queue: [entry('entry-1')],
      activeEntryId: 'entry-1',
      positionSeconds: 0,
      volume: 1,
      muted: false
    }
    expect(parsePlaybackSnapshot({ ...valid, version: 2 })).toBeNull()
    expect(parsePlaybackSnapshot({ ...valid, queue: [entry('entry-1'), entry('entry-1')] })).toBeNull()
    expect(parsePlaybackSnapshot({ ...valid, queue: [{ ...entry('entry-1'), url: 'https://archive.org/audio' }] })).toBeNull()
    expect(parsePlaybackSnapshot({ ...valid, activeEntryId: 'missing' })).toBeNull()
    expect(parsePlaybackSnapshot({ ...valid, positionSeconds: -1 })).toBeNull()
    expect(parsePlaybackSnapshot({ ...valid, completed: 'true' })).toBeNull()
    expect(parsePlaybackSnapshot({ ...valid, activeEntryId: null, completed: true })).toBeNull()
    expect(restorePlaybackSnapshot(valid)?.status).toBe('paused')
    expect(restorePlaybackSnapshot({ ...valid, completed: false })?.status).toBe('paused')
  })

  it('round-trips legacy snapshots without a runtime duration using entry duration', () => {
    const saved = {
      version: 1,
      queue: [entry('entry-1')],
      activeEntryId: 'entry-1',
      positionSeconds: 100,
      volume: 1,
      muted: false
    }
    expect(parsePlaybackSnapshot(saved)).toEqual(saved)
    const restored = restorePlaybackSnapshot(saved)!
    expect(restored).toMatchObject({ status: 'paused', positionSeconds: 100, durationSeconds: 120 })
    expect(restorePlaybackSnapshot(JSON.parse(serializePlaybackSnapshot(restored)))).toEqual(restored)
  })

  it('rejects invalid snapshot durations and accepts an explicitly unknown duration', () => {
    const saved = {
      version: 1,
      queue: [entry('entry-1')],
      activeEntryId: 'entry-1',
      positionSeconds: 150,
      volume: 1,
      muted: false
    }
    for (const durationSeconds of [-1, 86401, Infinity, NaN, '120', undefined, {}, true]) {
      expect(parsePlaybackSnapshot({ ...saved, durationSeconds })).toBeNull()
    }
    expect(parsePlaybackSnapshot({ ...saved, activeEntryId: null, durationSeconds: 120 })).toBeNull()
    expect(restorePlaybackSnapshot({ ...saved, durationSeconds: null })).toMatchObject({
      status: 'paused', positionSeconds: 150, durationSeconds: null
    })
    expect(restorePlaybackSnapshot({ ...saved, durationSeconds: 180 })).toMatchObject({
      status: 'paused', positionSeconds: 150, durationSeconds: 180
    })
    expect(restorePlaybackSnapshot({ ...saved, positionSeconds: 200, durationSeconds: 180 })?.positionSeconds).toBe(180)
  })

  it('round-trips an unknown runtime duration without clamping to entry metadata', () => {
    const state: PlaybackState = {
      queue: [entry('entry-1', 'track-1', 30)],
      activeEntryId: 'entry-1',
      status: 'paused',
      positionSeconds: 150,
      durationSeconds: null,
      volume: 1,
      muted: false,
      error: null
    }
    const saved = JSON.parse(serializePlaybackSnapshot(state))
    expect(saved).toHaveProperty('durationSeconds', null)
    expect(restorePlaybackSnapshot(saved)).toEqual(state)
  })

  it.each([null, 30])('restores completion with runtime duration when entry duration is %s', async entryDuration => {
    const storage = memoryStorage()
    const options = {
      storage,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async (item: PlaybackQueueEntry) => ({ url: `mock://${item.entryId}` }) }
    }
    const engine = new PlaybackEngine({ ...options, media: new FakeMedia() })
    engine.add([entry('entry-1', 'track-1', entryDuration)])
    await engine.play()
    await engine.handleMediaEvent({ type: 'time', positionSeconds: 180, durationSeconds: 180 }, 'entry-1', engine.getMediaSessionId()!)
    await engine.handleMediaEvent({ type: 'ended' }, 'entry-1', engine.getMediaSessionId()!)
    expect(JSON.parse(storage.value(PLAYER_STORAGE_KEY)!)).toMatchObject({ completed: true, positionSeconds: 180, durationSeconds: 180 })

    const media = new FakeMedia()
    const restored = new PlaybackEngine({ ...options, media })
    expect(restored.restore()).toMatchObject({ status: 'ended', positionSeconds: 180, durationSeconds: 180 })
    expect(media.paused).toBe(true)
    expect(media.source).toBeNull()
    expect(media.playCalls).toBe(0)
    restored.seek(150)
    expect(restored.getState()).toMatchObject({ status: 'paused', positionSeconds: 150, durationSeconds: 180 })
    await restored.play()
    expect(media.position).toBe(150)
    expect(restored.getState().status).toBe('playing')
  })

  it('preserves media duration and position on a paused active track with mismatched entry duration', async () => {
    const storage = memoryStorage()
    const options = {
      storage,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async (item: PlaybackQueueEntry) => ({ url: `mock://${item.entryId}` }) }
    }
    const engine = new PlaybackEngine({ ...options, media: new FakeMedia() })
    engine.add([entry('entry-1', 'track-1', 30)])
    await engine.play()
    await engine.handleMediaEvent({ type: 'time', positionSeconds: 150, durationSeconds: 180 }, 'entry-1', engine.getMediaSessionId()!)
    engine.pause()

    const media = new FakeMedia()
    const restored = new PlaybackEngine({ ...options, media })
    expect(restored.restore()).toMatchObject({ status: 'paused', positionSeconds: 150, durationSeconds: 180 })
    expect(media.playCalls).toBe(0)
    restored.seek(170)
    expect(restored.getState().positionSeconds).toBe(170)
    await restored.play()
    expect(media.position).toBe(170)
  })

  it('restores a completed queue without autoplay and replays its first entry', async () => {
    const storage = memoryStorage()
    const options = {
      storage,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async (item: PlaybackQueueEntry) => ({ url: `mock://${item.entryId}` }) }
    }
    const engine = new PlaybackEngine({ ...options, media: new FakeMedia() })
    engine.add([entry('entry-1'), entry('entry-2')])
    await engine.play()
    await engine.handleMediaEvent({ type: 'ended' }, 'entry-1', engine.getMediaSessionId()!)
    await engine.handleMediaEvent({ type: 'ended' }, 'entry-2', engine.getMediaSessionId()!)
    expect(JSON.parse(storage.value(PLAYER_STORAGE_KEY)!)).toMatchObject({ version: 1, completed: true })

    const media = new FakeMedia()
    const restored = new PlaybackEngine({ ...options, media })
    expect(restored.restore()).toMatchObject({ activeEntryId: 'entry-2', status: 'ended' })
    expect(media.paused).toBe(true)
    expect(media.source).toBeNull()
    expect(media.playCalls).toBe(0)
    await restored.play()
    expect(restored.getState()).toMatchObject({ activeEntryId: 'entry-1', status: 'playing', positionSeconds: 0 })
  })

  it('restores a separately paused-at-end entry without treating it as completed', async () => {
    const storage = memoryStorage()
    const options = {
      storage,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async (item: PlaybackQueueEntry) => ({ url: `mock://${item.entryId}` }) }
    }
    const engine = new PlaybackEngine({ ...options, media: new FakeMedia() })
    engine.add([entry('entry-1'), entry('entry-2')])
    engine.select('entry-2')
    engine.seek(120)
    expect(JSON.parse(storage.value(PLAYER_STORAGE_KEY)!)).not.toHaveProperty('completed')

    const media = new FakeMedia()
    const restored = new PlaybackEngine({ ...options, media })
    expect(restored.restore()).toMatchObject({ activeEntryId: 'entry-2', status: 'paused', positionSeconds: 120 })
    expect(media.playCalls).toBe(0)
    await restored.play()
    expect(restored.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'playing', positionSeconds: 120 })
    expect(media.position).toBe(120)
  })

  it('still denies playback by default after restoring a completed queue', async () => {
    const saved = {
      version: 1,
      queue: [entry('entry-1', 'track-1', null)],
      activeEntryId: 'entry-1',
      positionSeconds: 180,
      durationSeconds: 180,
      volume: 1,
      muted: false,
      completed: true
    }
    const media = new FakeMedia()
    const engine = new PlaybackEngine({ media, storage: memoryStorage({ [PLAYER_STORAGE_KEY]: JSON.stringify(saved) }) })
    expect(engine.restore().status).toBe('ended')
    expect(media.playCalls).toBe(0)
    engine.seek(150)
    expect(engine.getState()).toMatchObject({ status: 'paused', positionSeconds: 150, durationSeconds: 180 })
    await engine.play()
    expect(engine.getState().status).toBe('error')
    expect(media.source).toBeNull()
    expect(media.playCalls).toBe(0)
  })

  it('does not serialize unknown nested URL properties', () => {
    const entryWithPrivateMetadata = entry('entry-1')
    Reflect.set(entryWithPrivateMetadata, 'privateMetadata', { url: 'https://example.test/audio' })
    const state: PlaybackState = {
      queue: [entryWithPrivateMetadata],
      activeEntryId: 'entry-1',
      status: 'paused',
      positionSeconds: 0,
      durationSeconds: 120,
      volume: 1,
      muted: false,
      error: null
    }

    const saved = serializePlaybackSnapshot(state)
    expect(saved).not.toContain('example.test')
    expect(saved).not.toContain('privateMetadata')
  })

  it('clamps volume and position and leaves legacy storage keys untouched', async () => {
    const saved = {
      version: 1,
      queue: [entry('entry-1')],
      activeEntryId: 'entry-1',
      positionSeconds: 500,
      volume: 3,
      muted: false
    }
    const legacyQueue = '[{"url":"https://example.test/audio"}]'
    const builderItems = '[{"id":"draft-1","title":"Saved draft"}]'
    const builderMeta = '{"title":"Saved setlist"}'
    const storage = memoryStorage({
      [PLAYER_STORAGE_KEY]: JSON.stringify(saved),
      'gd:builder:queue': legacyQueue,
      'gd:builder:items': builderItems,
      'gd:builder:meta': builderMeta
    })
    const media = new FakeMedia()
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      storage,
      resolver: { resolve: async () => ({ url: 'mock://authorized-source' }) }
    })
    const restored = engine.restore()

    expect(restored).toMatchObject({ positionSeconds: 120, volume: 1, muted: false, status: 'paused' })
    expect(media.paused).toBe(true)
    expect(media.source).toBeNull()
    expect(media.volume).toBe(1)
    expect(media.muted).toBe(false)
    expect(storage.reads()).toEqual([PLAYER_STORAGE_KEY])
    expect(storage.value('gd:builder:queue')).toBe(legacyQueue)
    expect(storage.value('gd:builder:items')).toBe(builderItems)
    expect(storage.value('gd:builder:meta')).toBe(builderMeta)
    expect(storage.value(PLAYER_STORAGE_KEY)).toContain('"version":1')
    expect(storage.writes().every(key => key === PLAYER_STORAGE_KEY)).toBe(true)
    expect(media.paused).toBe(true)
    expect(media.position).toBe(0)
    await engine.play()
    expect(media.position).toBe(120)
  })

  it('ignores malformed persisted state without rewriting it or touching legacy data', () => {
    const legacyQueue = '[{"url":"https://example.test/audio"}]'
    const storage = memoryStorage({
      [PLAYER_STORAGE_KEY]: '{invalid',
      'gd:builder:queue': legacyQueue
    })
    const engine = new PlaybackEngine({ media: new FakeMedia(), storage })

    expect(engine.restore()).toMatchObject({ queue: [], activeEntryId: null, status: 'idle' })
    expect(storage.value(PLAYER_STORAGE_KEY)).toBe('{invalid')
    expect(storage.value('gd:builder:queue')).toBe(legacyQueue)
  })
})

describe('playback engine', () => {
  it('defaults to denying playback without resolving any source', async () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({ media })
    engine.add([entry('entry-1')])
    await engine.play()

    expect(engine.getState().status).toBe('error')
    expect(engine.getState().error).toBe('Playback is unavailable')
    expect(media.source).toBeNull()
    expect(media.paused).toBe(true)
    expect(media.playCalls).toBe(0)
  })

  it('returns stable immutable snapshots that cannot alter queue, active identity, or preferences', () => {
    let notifiedState: PlaybackState | undefined
    const engine = new PlaybackEngine({ media: new FakeMedia(), onStateChange: state => { notifiedState = state } })
    engine.add([entry('entry-1')])
    const snapshot = engine.getState()
    const queueEntry = snapshot.queue[0]

    expect(engine.getState()).toBe(snapshot)
    expect(notifiedState).toBe(snapshot)
    expect(Object.isFrozen(snapshot)).toBe(true)
    expect(Object.isFrozen(snapshot.queue)).toBe(true)
    expect(Object.isFrozen(queueEntry)).toBe(true)
    expect(Reflect.set(snapshot, 'activeEntryId', null)).toBe(false)
    expect(Reflect.set(snapshot, 'volume', 0)).toBe(false)
    expect(Reflect.set(snapshot.queue, 'length', 0)).toBe(false)
    expect(Reflect.set(queueEntry, 'entryId', 'forged-entry')).toBe(false)

    expect(engine.getState()).toBe(snapshot)
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-1', volume: 1 })
    expect(engine.getState().queue).toEqual([entry('entry-1')])
    engine.setVolume(1)
    expect(engine.getState()).toBe(snapshot)
    engine.setVolume(0.5)
    expect(engine.getState()).not.toBe(snapshot)
    expect(engine.getState().volume).toBe(0.5)
  })

  it.each([
    ['null result', null],
    ['missing URL', {}],
    ['malformed URL', { url: '/relative/audio.mp3' }],
    ['unauthorized scheme', { url: 'https://authorized.test/audio.mp3' }],
    ['Archive host without authorization', { url: 'https://archive.org/download/item/audio.mp3' }],
    ['unauthorized mock host', { url: 'mock://untrusted/audio' }],
    ['extra resolver fields', { url: 'mock://authorized.test/audio', arbitrary: true }]
  ])('rejects %s before it reaches the media adapter', async (_label, result) => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async () => result as PlaybackSource }
    })
    engine.add([entry('entry-1')])
    await engine.play()

    expect(engine.getState().status).toBe('error')
    expect(media.sourceCalls.filter(source => source !== null)).toEqual([])
    expect(media.source).toBeNull()
    expect(media.paused).toBe(true)
    expect(media.playCalls).toBe(0)
  })

  it('does not allow mock resolver URLs without an explicitly injected source policy', async () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({
      media,
      resolver: { resolve: async () => ({ url: 'mock://authorized.test/audio' }) }
    })
    engine.add([entry('entry-1')])
    await engine.play()

    expect(engine.getState().status).toBe('error')
    expect(media.sourceCalls.filter(source => source !== null)).toEqual([])
    expect(media.source).toBeNull()
    expect(media.paused).toBe(true)
    expect(media.playCalls).toBe(0)
  })

  it('clears a previously authorized source when the next source is rejected', async () => {
    const media = new FakeMedia()
    let resolutionCount = 0
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: {
        resolve: async () => {
          resolutionCount += 1
          return resolutionCount === 1
            ? { url: 'mock://authorized.test/first-track' }
            : { url: 'https://unauthorized.test/rejected-track' }
        }
      }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2')])
    await engine.play()
    expect(media.source).toEqual({ url: 'mock://authorized.test/first-track' })
    expect(media.playCalls).toBe(1)

    engine.select('entry-2')
    await engine.play()

    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'error' })
    expect(media.sourceCalls.filter(source => source !== null)).toEqual([
      { url: 'mock://authorized.test/first-track' }
    ])
    expect(media.source).toBeNull()
    expect(media.paused).toBe(true)
    expect(media.playCalls).toBe(1)
  })

  it('transitions through loading, playing, pause, seek and media progress', async () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async () => ({ url: 'mock://authorized-test-source' }) }
    })
    engine.add([entry('entry-1')])
    expect(engine.getState().status).toBe('paused')
    const play = engine.play()
    expect(engine.getState().status).toBe('loading')
    await play
    expect(engine.getState().status).toBe('playing')
    const sessionId = engine.getMediaSessionId()
    expect(sessionId).not.toBeNull()
    engine.handleMediaEvent({ type: 'waiting' }, 'entry-1', sessionId!)
    expect(engine.getState().status).toBe('buffering')
    engine.handleMediaEvent({ type: 'playing' }, 'entry-1', sessionId!)
    engine.handleMediaEvent({ type: 'time', positionSeconds: 150, durationSeconds: 120 }, 'entry-1', sessionId!)
    expect(engine.getState()).toMatchObject({ status: 'playing', positionSeconds: 120, durationSeconds: 120 })
    engine.seek(500)
    engine.setVolume(1.5)
    engine.setMuted(true)
    expect(engine.getState()).toMatchObject({ positionSeconds: 120, volume: 1, muted: true })
    engine.pause()
    expect(engine.getState().status).toBe('paused')
    expect(media.paused).toBe(true)
  })

  it('keeps the active entry stable through reorder and selects replacement/removal entries', () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({ media })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2'), entry('entry-3', 'track-3')])
    engine.select('entry-2')
    engine.reorder(['entry-3', 'entry-2', 'entry-1'])
    expect(engine.getState().activeEntryId).toBe('entry-2')
    expect(engine.getState().queue.map(item => item.entryId)).toEqual(['entry-3', 'entry-2', 'entry-1'])
    engine.remove('entry-2')
    expect(engine.getState().activeEntryId).toBe('entry-1')
    engine.replace([entry('replacement')])
    expect(engine.getState()).toMatchObject({ activeEntryId: 'replacement', status: 'paused' })
    engine.clear()
    expect(engine.getState()).toMatchObject({ queue: [], activeEntryId: null, status: 'idle' })
  })

  it('uses the replacement duration when removing the active entry', () => {
    const engine = new PlaybackEngine({ media: new FakeMedia() })
    engine.replace([entry('first', 'track-1', 42), entry('second', 'track-2', 75)])
    engine.remove('first')
    expect(engine.getState()).toMatchObject({ activeEntryId: 'second', durationSeconds: 75, positionSeconds: 0, status: 'paused' })
    engine.remove('second')
    expect(engine.getState()).toMatchObject({ activeEntryId: null, durationSeconds: null, status: 'idle' })
  })

  it('resolves a fresh source after pause and ignores the old session', async () => {
    const media = new FakeMedia()
    let resolveCount = 0
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async () => { resolveCount += 1; return { url: 'mock://authorized-source' } } }
    })
    engine.add([entry('entry-1')])
    await engine.play()
    const firstSessionId = engine.getMediaSessionId()
    engine.pause()
    expect(engine.getState().status).toBe('paused')
    await engine.play()
    expect(engine.getState().status).toBe('playing')
    expect(resolveCount).toBe(2)
    const resumedSessionId = engine.getMediaSessionId()
    engine.handleMediaEvent({ type: 'error', message: 'stale event' }, 'entry-1', firstSessionId ?? -1)
    expect(engine.getState().status).toBe('playing')
    expect(resumedSessionId).not.toBe(firstSessionId)
  })

  it('advances on ended and enters ended state at queue completion', async () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async entryValue => ({ url: `mock://${entryValue.entryId}` }) }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2')])
    await engine.play()
    const firstSession = engine.getMediaSessionId()
    await engine.handleMediaEvent({ type: 'ended' }, 'entry-1', firstSession!)
    expect(engine.getState().activeEntryId).toBe('entry-2')
    expect(engine.getState().status).toBe('playing')
    const secondSession = engine.getMediaSessionId()
    await engine.handleMediaEvent({ type: 'ended' }, 'entry-2', secondSession!)
    expect(engine.getState().status).toBe('ended')
    expect(media.paused).toBe(true)
    await engine.play()
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-1', status: 'playing', positionSeconds: 0 })
  })

  it('resumes the active entry at a requested position after queue completion', async () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async entryValue => ({ url: `mock://${entryValue.entryId}` }) }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2')])
    await engine.play()
    await engine.handleMediaEvent({ type: 'ended' }, 'entry-1', engine.getMediaSessionId()!)
    await engine.handleMediaEvent({ type: 'ended' }, 'entry-2', engine.getMediaSessionId()!)

    engine.seek(35)
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'paused', positionSeconds: 35 })
    await engine.play()
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'playing', positionSeconds: 35 })
    expect(media.position).toBe(35)
  })

  it('restarts the active track from zero and cancels an older resolution', async () => {
    const media = new FakeMedia()
    const resolution = deferred<PlaybackSource>()
    let count = 0
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: () => ++count === 1 ? resolution.promise : Promise.resolve({ url: 'mock://authorized.test/new' }) }
    })
    engine.add([entry('entry-1')])
    engine.seek(30)
    const stale = engine.play()
    await engine.restart()
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-1', status: 'playing', positionSeconds: 0 })
    expect(media.position).toBe(0)
    resolution.resolve({ url: 'mock://authorized.test/old' })
    await stale
    expect(media.source).toEqual({ url: 'mock://authorized.test/new' })
  })

  it('does not accept an event with a null session after playback failed', async () => {
    const engine = new PlaybackEngine({ media: new FakeMedia() })
    engine.add([entry('entry-1')])
    await engine.play()
    await engine.handleMediaEvent({ type: 'playing' }, 'entry-1', null as unknown as number)
    expect(engine.getState()).toMatchObject({ status: 'error', error: 'Playback is unavailable' })
  })

  it('does not expose URL-bearing resolver failures in playback state', async () => {
    const engine = new PlaybackEngine({
      media: new FakeMedia(),
      resolver: { resolve: async () => { throw new Error('Failure at https://private.test/audio?token=secret') } }
    })
    engine.add([entry('entry-1')])
    await engine.play()
    expect(engine.getState()).toMatchObject({ status: 'error', error: 'Playback is unavailable' })
    expect(JSON.stringify(engine.getState())).not.toContain('private.test')
  })

  it('supports previous and next navigation with explicit play actions', async () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async current => ({ url: `mock://${current.entryId}` }) }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2'), entry('entry-3', 'track-3')])
    await engine.next()
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'playing' })
    await engine.next()
    expect(engine.getState().activeEntryId).toBe('entry-3')
    await engine.previous()
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'playing' })
  })

  it('ignores stale resolver results and stale media events', async () => {
    const media = new FakeMedia()
    const firstResolution = deferred<PlaybackSource>()
    let firstResolutionCalls = 0
    let firstResolutionSignal: AbortSignal | undefined
    const resolvedEntryIds: string[] = []
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: {
        resolve: (current, signal) => {
          resolvedEntryIds.push(current.entryId)
          if (current.entryId === 'entry-1' && firstResolutionCalls === 0) {
            firstResolutionCalls += 1
            firstResolutionSignal = signal
            return firstResolution.promise
          }
          return Promise.resolve({ url: current.entryId === 'entry-2' ? 'mock://second' : `mock://${current.entryId}` })
        }
      }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2')])
    const stalePlay = engine.play()
    engine.select('entry-2')
    expect(firstResolutionSignal?.aborted).toBe(true)
    await engine.play()
    const activeSession = engine.getMediaSessionId()
    engine.handleMediaEvent({ type: 'error', message: 'stale event' }, 'entry-2', (activeSession ?? 1) - 1)
    expect(engine.getState().status).toBe('playing')
    firstResolution.resolve({ url: 'mock://first' })
    await stalePlay

    expect(resolvedEntryIds).toEqual(['entry-1', 'entry-2'])
    expect(media.source).toEqual({ url: 'mock://second' })
    expect(engine.getState().activeEntryId).toBe('entry-2')
    expect(engine.getState().status).toBe('playing')
  })

  it.each(['pause', 'clear', 'remove active entry'] as const)('ignores a resolver result after %s while resolution is pending', async operation => {
    const media = new FakeMedia()
    const resolution = deferred<PlaybackSource>()
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: () => resolution.promise }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2')])
    const pendingPlay = engine.play()

    if (operation === 'pause') engine.pause()
    if (operation === 'clear') engine.clear()
    if (operation === 'remove active entry') engine.remove('entry-1')
    resolution.resolve({ url: 'mock://authorized.test/stale' })
    await pendingPlay

    expect(media.sourceCalls.filter(source => source !== null)).toEqual([])
    expect(media.paused).toBe(true)
    if (operation === 'remove active entry') expect(engine.getState().activeEntryId).toBe('entry-2')
    if (operation === 'clear') expect(engine.getState().queue).toEqual([])
  })

  it('does not resume playback when media.play completes after pause', async () => {
    const media = new FakeMedia()
    const playGate = deferred<void>()
    media.playGates.push(playGate.promise)
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async () => ({ url: 'mock://authorized.test/audio' }) }
    })
    engine.add([entry('entry-1')])
    const pendingPlay = engine.play()
    await media.playStarted.promise

    engine.pause()
    playGate.resolve(undefined)
    await pendingPlay

    expect(engine.getState().status).toBe('paused')
    expect(media.paused).toBe(true)
  })

  it('does not let delayed play completion interrupt the newly selected track', async () => {
    const media = new FakeMedia()
    const firstPlayGate = deferred<void>()
    media.playGates.push(firstPlayGate.promise)
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async current => ({ url: `mock://authorized.test/${current.entryId}` }) }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2')])
    const firstPlay = engine.play()
    await media.playStarted.promise

    engine.select('entry-2')
    await engine.play()
    firstPlayGate.resolve(undefined)
    await firstPlay

    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'playing' })
    expect(media.source).toEqual({ url: 'mock://authorized.test/entry-2' })
    expect(media.paused).toBe(false)
  })

  it('contains source-resolution failure during automatic advancement', async () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: {
        resolve: async current => {
          if (current.entryId === 'entry-2') throw new Error('next source unavailable')
          return { url: 'mock://authorized.test/entry-1' }
        }
      }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2')])
    await engine.play()

    await expect(engine.handleMediaEvent({ type: 'ended' }, 'entry-1', engine.getMediaSessionId()!)).resolves.toBeUndefined()
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'error', error: 'Playback is unavailable' })
  })

  it('ignores a delayed stale media.play rejection after selecting another track', async () => {
    const media = new FakeMedia()
    const firstPlayGate = deferred<void>()
    media.playGates.push(firstPlayGate.promise)
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async current => ({ url: `mock://authorized.test/${current.entryId}` }) }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2')])
    const firstPlay = engine.play()
    await media.playStarted.promise

    engine.select('entry-2')
    await engine.play()
    firstPlayGate.reject(new Error('stale media failure'))
    await firstPlay

    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'playing', error: null })
    expect(media.paused).toBe(false)
  })

  it('pauses a delayed media.play completion after disposal', async () => {
    const media = new FakeMedia()
    const playGate = deferred<void>()
    media.playGates.push(playGate.promise)
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async () => ({ url: 'mock://authorized.test/audio' }) }
    })
    engine.add([entry('entry-1')])
    const pendingPlay = engine.play()
    await media.playStarted.promise

    engine.dispose()
    playGate.resolve(undefined)
    await pendingPlay

    expect(media.paused).toBe(true)
    expect(media.source).toBeNull()
  })

  it('returns Promise<void> and ignores repeated or stale ended events', async () => {
    const media = new FakeMedia()
    const engine = new PlaybackEngine({
      media,
      sourcePolicy: allowTestMockSources,
      resolver: { resolve: async current => ({ url: `mock://authorized.test/${current.entryId}` }) }
    })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2'), entry('entry-3', 'track-3')])
    await engine.play()
    const firstSessionId = engine.getMediaSessionId()!
    const firstEnded = engine.handleMediaEvent({ type: 'ended' }, 'entry-1', firstSessionId)
    expect(firstEnded).toBeInstanceOf(Promise)
    const repeatedEnded = engine.handleMediaEvent({ type: 'ended' }, 'entry-1', firstSessionId)
    await Promise.all([firstEnded, repeatedEnded])

    expect(engine.getState().activeEntryId).toBe('entry-2')
    const secondSessionId = engine.getMediaSessionId()!
    await engine.handleMediaEvent({ type: 'ended' }, 'entry-1', firstSessionId)
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'playing' })
    await engine.handleMediaEvent({ type: 'error', message: 'stale failure' }, 'entry-1', firstSessionId)
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'playing', error: null })
    await engine.handleMediaEvent({ type: 'ended' }, 'entry-2', secondSessionId)
    expect(engine.getState().activeEntryId).toBe('entry-3')
  })

  it('handles autoplay rejection, media errors and active-entry removal', async () => {
    const media = new FakeMedia()
    media.playError = new Error('autoplay blocked')
    const engine = new PlaybackEngine({ media, sourcePolicy: allowTestMockSources, resolver: { resolve: async () => ({ url: 'mock://authorized' }) } })
    engine.add([entry('entry-1'), entry('entry-2', 'track-2')])
    await engine.play()
    expect(engine.getState()).toMatchObject({ status: 'error', error: 'Playback is unavailable' })
    const sessionId = engine.getMediaSessionId()
    engine.handleMediaEvent({ type: 'error', message: 'media failed' }, 'entry-1', sessionId!)
    expect(engine.getState()).toMatchObject({ status: 'error', error: 'Playback is unavailable' })
    engine.remove('entry-1')
    expect(engine.getState()).toMatchObject({ activeEntryId: 'entry-2', status: 'paused' })
    expect(media.source).toBeNull()
  })
})
