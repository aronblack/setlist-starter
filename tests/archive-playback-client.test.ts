import { afterEach, describe, expect, it, vi } from 'vitest'
import { archiveSourcePolicy, archiveSourceResolver } from '../lib/player/archive-source'
import { eligibleArchiveEntries } from '../lib/player/archive-queue'
import { createDevToneQueue } from '../lib/player/dev-tones'
import { PlaybackEngine } from '../lib/player/engine'
import type { PlaybackQueueEntry } from '../lib/player/types'
import cornellCapture from './fixtures/archive/archive-cornell.formatted.json'

const entry: PlaybackQueueEntry = {
  entryId: 'entry', recordingId: 'recording-one', trackId: `archive-sha256:${'a'.repeat(64)}`,
  title: 'Track', date: null, venue: null, durationSeconds: null, sourceType: null
}

afterEach(() => vi.unstubAllGlobals())

describe('Archive source policy', () => {
  it('accepts only canonical initial Archive paths for the exact recording', () => {
    expect(archiveSourcePolicy.isAuthorized(new URL('https://archive.org/download/recording-one/track%20one.mp3'), entry)).toBe(true)
    for (const address of [
      'http://archive.org/download/recording-one/track.mp3',
      'https://other.test/download/recording-one/track.mp3',
      'https://user@archive.org/download/recording-one/track.mp3',
      'https://archive.org:444/download/recording-one/track.mp3',
      'https://archive.org/download/recording-two/track.mp3',
      'https://archive.org/download/recording-one/a%2Fb.mp3',
      'https://archive.org/download/recording-one/a%252Fb.mp3',
      'https://archive.org/download/recording-one/track.mp3?x=1',
      'https://archive.org/download/recording-one/track.mp3#fragment',
      'https://archive.org/download/recording-one/track.flac'
    ]) expect(archiveSourcePolicy.isAuthorized(new URL(address), entry)).toBe(false)
    expect(archiveSourcePolicy.isAuthorized(new URL('https://archive.org/download/recording-one/track.mp3'), createDevToneQueue()[0])).toBe(false)
  })

  it('only submits identities and rejects noncanonical or malformed responses', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ authorization: 'allow', source: { url: 'https://archive.org/download/recording-one/track.mp3' } }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await archiveSourceResolver.resolve(entry, new AbortController().signal)).toEqual({ url: 'https://archive.org/download/recording-one/track.mp3' })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ recordingId: entry.recordingId, trackId: entry.trackId })
    for (const source of [null, { url: 'https://archive.org:443/download/recording-one/track.mp3' }, { url: 'https://evil.test/a.mp3' }, { url: 'https://archive.org/download/recording-one/track.mp3', extra: true }]) {
      fetchMock.mockResolvedValueOnce(Response.json({ authorization: 'allow', source }))
      await expect(archiveSourceResolver.resolve(entry, new AbortController().signal)).rejects.toThrow('Playback unavailable')
    }
  })

  it('reports a rate-limited consultation as unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json({ authorization: 'deny', availability: 'unavailable' }, { status: 429 })))
    const failure = await archiveSourceResolver.resolve(entry, new AbortController().signal).catch(error => error)
    expect(failure).toBeInstanceOf(Error)
    expect(failure.message).toBe('Playback unavailable')
  })

  it('re-resolves after pause and never persists a resolved source', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ authorization: 'allow', source: { url: 'https://archive.org/download/recording-one/track.mp3' } }))
    vi.stubGlobal('fetch', fetchMock)
    const writes: string[] = []
    const engine = new PlaybackEngine({
      resolver: archiveSourceResolver,
      sourcePolicy: archiveSourcePolicy,
      storage: { getItem: () => null, setItem: (_key, value) => { writes.push(value) } },
      media: { setSource() {}, async play() {}, pause() {}, seek() {}, setVolume() {}, setMuted() {} }
    })
    engine.replace([entry])
    await engine.play()
    engine.pause()
    await engine.play()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(writes.length).toBeGreaterThan(0)
    expect(writes.join(' ')).not.toContain('archive.org/download')
    engine.dispose()
  })
})

describe('recording queue', () => {
  const recording = { identifier: entry.recordingId, itemUrl: null }
  const track = { id: entry.trackId, title: 'Track', discNumber: null, trackNumber: null, durationSeconds: null, order: 1 }

  it('accepts the captured Cornell response and queues a track with a long recording source', async () => {
    const identifier = 'gd1977-05-08.137572.mtx-2aud.dusborne.flac16'
    const trackId = 'archive-sha256:00138187d0e1ae9f3306cba0f07253ec8c2431852e2ef9e6006d90b77e377b02'
    const url = 'https://archive.org/download/gd1977-05-08.137572.mtx-2aud.dusborne.flac16/gd77-05-08s2t02.mp3'
    const source = cornellCapture.metadata.source
    expect(typeof source).toBe('string')
    if (typeof source !== 'string') throw new Error('Expected Cornell recording source')
    expect(source.length).toBeGreaterThan(500)
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ authorization: 'allow', source: { url } }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await eligibleArchiveEntries(
      { identifier, itemUrl: null, source },
      [{ ...track, id: trackId, title: 'Scarlet Begonias' }],
      new AbortController().signal,
      () => 'cornell-entry'
    )
    expect(result.entries).toHaveLength(1)
    expect(result.entries[0]).toMatchObject({ recordingId: identifier, trackId, sourceType: null })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await archiveSourceResolver.resolve(result.entries[0], new AbortController().signal)).toEqual({ url })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ recordingId: identifier, trackId })
    const engine = new PlaybackEngine({ media: { setSource() {}, async play() {}, pause() {}, seek() {}, setVolume() {}, setMuted() {} } })
    expect(() => engine.replace(result.entries)).not.toThrow()
    expect(engine.getState().queue).toEqual(result.entries)
    engine.dispose()
  })

  it('deduplicates identities and queues tracks without requesting media sources', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const tracks = [track, track, { ...track, id: undefined }, { ...track, id: `archive-sha256:${'b'.repeat(64)}` }]
    let counter = 0
    const result = await eligibleArchiveEntries(recording, tracks, new AbortController().signal, () => `entry-${counter++}`)
    expect(result.entries).toHaveLength(2)
    expect(result.excluded).toBe(1)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(JSON.stringify(result.entries)).not.toContain('https://')
  })

  it('rejects cancelled actions before building the queue', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(eligibleArchiveEntries(recording, [track], controller.signal)).rejects.toThrow('cancelled')
  })

  it('preserves order and enforces the existing queue limit', async () => {
    const tracks = Array.from({ length: 501 }, (_, index) => ({ ...track, id: `id-${index}` }))
    let counter = 0
    const result = await eligibleArchiveEntries(recording, tracks, new AbortController().signal, () => `entry-${counter++}`)
    expect(result.entries).toHaveLength(500)
    expect(result.entries[0].trackId).toBe('id-0')
    expect(result.entries[499].trackId).toBe('id-499')
    expect(result.truncated).toBe(true)
  })
})