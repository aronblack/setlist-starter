import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { descriptiveTrackIdentity } from '../lib/archive/item-service'
import { normalizeArchiveRecording } from '../lib/archive/normalize'
import { resolveArchivePlayback } from '../lib/archive/playback-consultation'
import type { ArchiveMetadataResponse } from '../lib/archive/types'
import cornellCapture from './fixtures/archive/archive-cornell.compact.json'
import soundboardCapture from './fixtures/archive/archive-soundboard.compact.json'
import audience1988Capture from './fixtures/archive/archive-1988-candyman.compact.json'
import audience1976Capture from './fixtures/archive/archive-1976-restricted.compact.json'
import soundboard1989Capture from './fixtures/archive/archive-1989-sbd-restricted.compact.json'

const recordingId = 'synthetic-recording'
const original = { name: 'private.flac', source: 'original', private: 'true' }
const derivative = { name: 'public.mp3', source: 'derivative', original: 'private.flac', private: 'false' }
const fixture: ArchiveMetadataResponse = {
  metadata: { identifier: recordingId, collection: ['GratefulDead', 'stream_only'], access: 'stream_only', 'access-restricted-item': false },
  files: [original, derivative]
}
const trackId = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, fixture).tracks[0].id)
const identity = { recordingId, trackId }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response(null, { status: 403 })))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Archive playback resolution', () => {
  it('resolves an explicitly public MP3 derivative of a private original for stream-only access', async () => {
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => fixture }))
      .toEqual({ url: 'https://archive.org/download/synthetic-recording/public.mp3' })
  })

  it.each([
    { stream_only: false, 'stream-only': true },
    { stream_only: true, 'stream-only': false },
    { stream_only: 'FALSE', 'stream-only': 'true' },
    { stream_only: false },
    { access_status: 'public' },
    { access_status: 'bogus' },
    { restricted: false, 'access-restricted': true },
    { downloadable: true, stream_only: true },
    { downloadable: true }
  ])('denies contradictory or malformed item evidence %j', async evidence => {
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata: { ...fixture.metadata, ...evidence } }) })).toBeNull()
  })

  it('accepts a single consistent stream-only flag', async () => {
    const metadata = { identifier: recordingId, collection: ['GratefulDead', 'stream_only'], stream_only: true, 'access-restricted-item': false }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) })).not.toBeNull()
  })

  it('accepts an omitted item restriction flag with explicit public access', async () => {
    const metadata = { identifier: recordingId, collection: ['GratefulDead'], access: 'public' }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) }))
      .toEqual({ url: 'https://archive.org/download/synthetic-recording/public.mp3' })
  })

  it('resolves a linked MP3 when optional item access fields are absent', async () => {
    const metadata = { identifier: recordingId, collection: ['GratefulDead'] }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) }))
      .toEqual({ url: 'https://archive.org/download/synthetic-recording/public.mp3' })
  })

  it.each(['access', 'access_status', 'access-status'])('denies collection stream-only with downloadable %s', async key => {
    const metadata = { identifier: recordingId, collection: ['GratefulDead', 'stream_only'], [key]: 'downloadable', 'access-restricted-item': false }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) })).toBeNull()
  })

  it.each([
    { access: 'downloadable' },
    { access: 'public', downloadable: true },
    { access: 'public', stream_only: false }
  ])('denies a padded stream-only collection with contradictory evidence %j', async evidence => {
    const metadata = { identifier: recordingId, collection: ['GratefulDead', ' stream_only '], 'access-restricted-item': false, ...evidence }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) })).toBeNull()
  })

  it.each([
    { collection: ['GratefulDead', ' stream_only '], access: 'stream_only' },
    { collection: ['GratefulDead'], access: 'downloadable' },
    { collection: ['GratefulDead', ' STREAM_ONLY '], access: 'downloadable' }
  ])('accepts consistent collection and access evidence %j', async evidence => {
    const metadata = { identifier: recordingId, 'access-restricted-item': false, ...evidence }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) }))
      .toEqual({ url: 'https://archive.org/download/synthetic-recording/public.mp3' })
  })

  it.each([null, 42, {}, ['stream_only'], '', '   '])('denies malformed collection evidence %j', async entry => {
    const metadata = { ...fixture.metadata, collection: ['GratefulDead', ' stream_only ', entry] }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) })).toBeNull()
  })

  it.each([{ downloadable: true }, { downloadable: 'true' }, { downloadable: ' TRUE ' }])('denies collection stream-only with downloadable flag %j', async evidence => {
    const metadata = { identifier: recordingId, collection: ['GratefulDead', 'stream_only'], access: 'public', 'access-restricted-item': false, ...evidence }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) })).toBeNull()
  })

  it.each([false, 'false', 'FALSE', ' FaLsE '])('accepts explicit non-downloadable stream-only derivatives: %s', async downloadable => {
    const metadata = { ...fixture.metadata, downloadable }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) })).not.toBeNull()
  })

  it.each([{ stream_only: false, 'stream-only': true }, { stream_only: true, 'stream-only': false }, { downloadable: 'invalid' }, { is_dark: true }])
    ('denies additional file-level restriction evidence %j', async evidence => {
      expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, files: [original, { ...derivative, ...evidence }] }) })).toBeNull()
    })

  it.each(['stream_only', 'stream-only', 'downloadable'])('denies additional %s evidence on the selected file', async key => {
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, files: [original, { ...derivative, [key]: true }] }) })).toBeNull()
  })

  it('denies a downloadable status paired with a stream-only flag', async () => {
    const metadata = { identifier: recordingId, collection: ['GratefulDead'], access: 'downloadable', stream_only: true, 'access-restricted-item': false }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => ({ ...fixture, metadata }) })).toBeNull()
  })

  it('uses the normalized deterministic choice when both original and derivative are public MP3s', async () => {
    const payload = { ...fixture, files: [
      { name: 'a-original.mp3', source: 'original', private: 'false' },
      { name: 'z-derivative.mp3', source: 'derivative', original: 'a-original.mp3', private: 'false' }
    ] }
    const id = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, payload).tracks[0].id)
    expect(await resolveArchivePlayback({ recordingId, trackId: id }, { getMetadata: async () => payload }))
      .toEqual({ url: 'https://archive.org/download/synthetic-recording/a-original.mp3' })
  })

  it('allows a public original MP3 for public and stream-only items', async () => {
    const payload = { metadata: { identifier: recordingId, collection: ['GratefulDead'], access: 'public', 'access-restricted-item': false }, files: [{ name: 'original.mp3', source: 'original', private: 'false' }] }
    const id = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, payload).tracks[0].id)
    const resolve = (metadata: ArchiveMetadataResponse) => resolveArchivePlayback({ recordingId, trackId: id }, { getMetadata: async () => metadata })
    expect(await resolve(payload)).toEqual({ url: 'https://archive.org/download/synthetic-recording/original.mp3' })
    expect(await resolve({ ...payload, metadata: { ...payload.metadata, collection: ['GratefulDead', 'stream_only'] } })).not.toBeNull()
    expect(await resolve({ ...payload, metadata: { ...payload.metadata, downloadable: false } })).not.toBeNull()
    expect(await resolve({ ...payload, files: [{ name: 'original.mp3', source: 'original' }] }))
      .toEqual({ url: 'https://archive.org/download/synthetic-recording/original.mp3' })
  })

  it.each(['', 'sometimes', null, 0])
    ('denies an original MP3 with malformed downloadable evidence: %j', async downloadable => {
      const payload = { metadata: { identifier: recordingId, collection: ['GratefulDead'], access: 'public', 'access-restricted-item': false, downloadable }, files: [{ name: 'original.mp3', source: 'original', private: 'false' }] }
      const id = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, payload).tracks[0].id)
      expect(await resolveArchivePlayback({ recordingId, trackId: id }, { getMetadata: async () => payload })).toBeNull()
    })

  it.each([true, 'true', ' TRUE '])('permits a public original with normalized downloadable evidence: %j', async downloadable => {
    const payload = { metadata: { identifier: recordingId, collection: ['GratefulDead'], access: 'public', 'access-restricted-item': false, downloadable }, files: [{ name: 'original.mp3', source: 'original', private: 'false' }] }
    const id = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, payload).tracks[0].id)
    expect(await resolveArchivePlayback({ recordingId, trackId: id }, { getMetadata: async () => payload }))
      .toEqual({ url: 'https://archive.org/download/synthetic-recording/original.mp3' })
  })

  it('resolves Candyman from the supplied 1988 audience metadata', async () => {
    const payload = audience1988Capture as ArchiveMetadataResponse
    const identifier = payload.metadata!.identifier as string
    const tracks = normalizeArchiveRecording(identifier, payload).tracks
    expect(tracks).toHaveLength(1)
    expect(tracks[0]).toMatchObject({ title: 'gd88-03-16 t05 Candyman', trackNumber: 5, selectedFormat: 'mp3', selectedFilePrivate: null })
    expect(await resolveArchivePlayback(
      { recordingId: identifier, trackId: descriptiveTrackIdentity(tracks[0].id) },
      { getMetadata: async () => payload }
    )).toEqual({ url: `https://archive.org/download/${identifier}/Gd88-03-16T05Candyman.mp3` })
  })

  it('still rejects restricted, private, malformed or ambiguous 1988 metadata', async () => {
    const payload = audience1988Capture as ArchiveMetadataResponse
    const identifier = payload.metadata!.identifier as string
    const track = normalizeArchiveRecording(identifier, payload).tracks[0]
    const identity = { recordingId: identifier, trackId: descriptiveTrackIdentity(track.id) }
    const files = payload.files!
    const restricted: ArchiveMetadataResponse[] = [
      { ...payload, metadata: { ...payload.metadata, 'access-restricted-item': true } },
      { ...payload, metadata: { ...payload.metadata, private: true } },
      { ...payload, metadata: { ...payload.metadata, 'access-restricted-item': 'invalid' } },
      { ...payload, files: files.map(file => file.name === track.selectedFilename ? { ...file, private: 'true' } : file) },
      { ...payload, files: files.map(file => file.name === track.selectedFilename ? { ...file, private: 'invalid' } : file) },
      { ...payload, files: files.map(file => file.name === track.selectedFilename ? { ...file, original: 'missing.flac' } : file) },
      { ...payload, files: [...files, files[0]] }
    ]
    for (const response of restricted) {
      expect(await resolveArchivePlayback(identity, { getMetadata: async () => response })).toBeNull()
    }
    expect(await resolveArchivePlayback(
      { ...identity, trackId: `archive-sha256:${'0'.repeat(64)}` },
      { getMetadata: async () => payload }
    )).toBeNull()
  })

  it('resolves all Cornell MP3 derivatives from the unmodified stream-only capture', async () => {
    const payload = cornellCapture as ArchiveMetadataResponse
    const identifier = payload.metadata!.identifier as string
    const tracks = normalizeArchiveRecording(identifier, payload).tracks
    expect(tracks).toHaveLength(22)
    for (const track of tracks) {
      expect(track.originalFilePrivate).toBe(true)
      expect(track.selectedFilePrivate).toBeNull()
      expect(await resolveArchivePlayback(
        { recordingId: identifier, trackId: descriptiveTrackIdentity(track.id) },
        { getMetadata: async () => payload }
      )).toEqual({ url: `https://archive.org/download/${identifier}/${encodeURIComponent(track.selectedFilename!)}` })
    }
  })

  it('distinguishes a private Cornell original from private or explicitly public derivative evidence', async () => {
    const captured = cornellCapture as ArchiveMetadataResponse
    const identifier = captured.metadata!.identifier as string
    const track = normalizeArchiveRecording(identifier, captured).tracks[0]
    const id = descriptiveTrackIdentity(track.id)
    const resolve = (response: ArchiveMetadataResponse) => resolveArchivePlayback(
      { recordingId: identifier, trackId: id }, { getMetadata: async () => response }
    )
    expect(track.originalFilePrivate).toBe(true)
    expect(track.selectedFilePrivate).toBeNull()
    expect(await resolve(captured)).toEqual({ url: `https://archive.org/download/${identifier}/${encodeURIComponent(track.selectedFilename!)}` })
    expect(await resolve({
      ...captured,
      files: captured.files!.map(file => file.name === track.selectedFilename ? { ...file, private: 'true' } : file)
    })).toBeNull()
    expect(await resolve({
      ...captured,
      files: captured.files!.map(file => file.name === track.selectedFilename ? { ...file, private: 'false' } : file)
    })).toEqual({ url: `https://archive.org/download/${identifier}/${encodeURIComponent(track.selectedFilename!)}` })
  })

  it.each([null, '', 'unknown', 0])('denies malformed derivative privacy evidence: %j', async value => {
    expect(await resolveArchivePlayback(identity, {
      getMetadata: async () => ({ ...fixture, files: [original, { ...derivative, private: value }] })
    })).toBeNull()
  })

  it.each([null, '', 'unknown', 0])('does not use original privacy to deny an independently eligible derivative: %j', async value => {
    expect(await resolveArchivePlayback(identity, {
      getMetadata: async () => ({ ...fixture, files: [{ ...original, private: value }, derivative] })
    })).toEqual({ url: 'https://archive.org/download/synthetic-recording/public.mp3' })
  })

  it.each([null, '', 'unknown', 0])('denies malformed item evidence: %j', async value => {
    expect(await resolveArchivePlayback(identity, {
      getMetadata: async () => ({ ...fixture, metadata: { ...fixture.metadata, 'access-restricted-item': value } })
    })).toBeNull()
  })

  it('resolves a uniquely identified public MP3 with no original lineage', async () => {
    const payload = { metadata: { identifier: recordingId, collection: ['GratefulDead'] }, files: [{ name: 'track.mp3', title: 'Track' }] }
    const track = normalizeArchiveRecording(recordingId, payload).tracks[0]
    expect(await resolveArchivePlayback({ recordingId, trackId: descriptiveTrackIdentity(track.id) }, { getMetadata: async () => payload }))
      .toEqual({ url: 'https://archive.org/download/synthetic-recording/track.mp3' })
  })

  it('deterministically selects one eligible MP3 derivative when several exist', async () => {
    const payload = { ...fixture, files: [original, { ...derivative, name: 'z.mp3' }, { ...derivative, name: 'a.mp3' }] }
    const selectedTrack = normalizeArchiveRecording(recordingId, payload).tracks[0]
    expect(await resolveArchivePlayback(
      { recordingId, trackId: descriptiveTrackIdentity(selectedTrack.id) }, { getMetadata: async () => payload }
    )).toEqual({ url: 'https://archive.org/download/synthetic-recording/a.mp3' })
  })

  it('rejects malformed source metadata on the selected MP3', async () => {
    const payload = { ...fixture, files: [original, { ...derivative, original: null }] }
    const selectedTrack = normalizeArchiveRecording(recordingId, payload).tracks.find(track => track.selectedFilename === derivative.name)!
    expect(await resolveArchivePlayback(
      { recordingId, trackId: descriptiveTrackIdentity(selectedTrack.id) }, { getMetadata: async () => payload }
    )).toBeNull()
  })

  it('resolves the selected soundboard derivative without a media preflight', async () => {
    const payload = soundboardCapture as ArchiveMetadataResponse
    const identifier = payload.metadata!.identifier as string
    const track = normalizeArchiveRecording(identifier, payload).tracks[0]
    expect(payload.metadata!['access-restricted-item']).toBe('true')
    expect(track.originalFilePrivate).toBe(true)
    expect(track.selectedFilePrivate).toBeNull()
    const soundboardIdentity = { recordingId: identifier, trackId: descriptiveTrackIdentity(track.id) }
    expect(await resolveArchivePlayback(soundboardIdentity, { getMetadata: async () => payload }))
      .toEqual({ url: `https://archive.org/download/${identifier}/${encodeURIComponent(track.selectedFilename!)}` })
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([audience1976Capture, soundboard1989Capture])('resolves a stream-only derivative from the restricted capture', async capture => {
    const payload = capture as ArchiveMetadataResponse
    const identifier = payload.metadata!.identifier as string
    const track = normalizeArchiveRecording(identifier, payload).tracks[0]
    expect(payload.metadata!['access-restricted-item']).toBe('true')
    expect(track.originalFilePrivate).toBe(true)
    expect(track.selectedFilePrivate).toBeNull()
    expect(await resolveArchivePlayback(
      { recordingId: identifier, trackId: descriptiveTrackIdentity(track.id) },
      { getMetadata: async () => payload }
    )).toEqual({ url: `https://archive.org/download/${identifier}/${encodeURIComponent(track.selectedFilename!)}` })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('denies a restricted derivative explicitly marked private without making a media request', async () => {
    const captured = audience1976Capture as ArchiveMetadataResponse
    const identifier = captured.metadata!.identifier as string
    const track = normalizeArchiveRecording(identifier, captured).tracks[0]
    const payload = {
      ...captured,
      files: captured.files!.map(file => file.name === track.selectedFilename ? { ...file, private: 'true' } : file)
    }
    expect(await resolveArchivePlayback(
      { recordingId: identifier, trackId: descriptiveTrackIdentity(track.id) },
      { getMetadata: async () => payload }
    )).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['audience', 'soundboard', 'matrix'])('accepts evidenced collection access for %s without inventing categories', async source => {
    const payload = { ...fixture, metadata: { ...fixture.metadata, source } }
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => payload })).not.toBeNull()
  })

  it('expires cached metadata and observes a later restriction', async () => {
    vi.resetModules()
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(fixture))
      .mockResolvedValueOnce(Response.json({ ...fixture, metadata: { ...fixture.metadata, access: 'restricted', 'access-restricted-item': true } }))
    vi.stubGlobal('fetch', fetchMock)
    const { resolveArchivePlayback: resolve } = await import('../lib/archive/playback-consultation')
    expect(await resolve(identity)).not.toBeNull()
    expect(await resolve(identity)).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(10_001)
    expect(await resolve(identity)).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('shares a lookup while cancelling only the individual waiter', async () => {
    vi.resetModules()
    let finish!: (response: Response) => void
    let upstreamSignal: AbortSignal | undefined
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      upstreamSignal = init?.signal ?? undefined
      return new Promise(resolve => { finish = resolve })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { resolveArchivePlayback: resolve } = await import('../lib/archive/playback-consultation')
    const first = new AbortController()
    const second = new AbortController()
    const cancelled = resolve(identity, { signal: first.signal })
    const remaining = resolve(identity, { signal: second.signal })
    first.abort()
    expect(await cancelled).toBeNull()
    expect(upstreamSignal?.aborted).toBe(false)
    finish(Response.json(fixture))
    expect(await remaining).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('denies an abandoned permissive response even after a newer restriction is evicted', async () => {
    vi.resetModules()
    let finishOld!: (response: Response) => void
    let oldProcessed!: () => void
    const processed = new Promise<void>(resolve => { oldProcessed = resolve })
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
      .mockResolvedValueOnce(Response.json({ ...fixture, metadata: { ...fixture.metadata, access: 'restricted', 'access-restricted-item': true } }))
      .mockImplementation(async input => {
        const identifier = new URL(String(input)).pathname.split('/').pop()!
        return Response.json({ ...fixture, metadata: { ...fixture.metadata, identifier } })
      })
    vi.stubGlobal('fetch', fetchMock)
    const { resolveArchivePlayback: resolve } = await import('../lib/archive/playback-consultation')
    const controller = new AbortController()
    const old = resolve(identity, { signal: controller.signal })
    controller.abort()
    expect(await old).toBeNull()
    expect(await resolve(identity)).toBeNull()
    for (let index = 0; index < 4; index += 1) {
      const identifier = `eviction-${index}`
      const payload = { ...fixture, metadata: { ...fixture.metadata, identifier } }
      const id = descriptiveTrackIdentity(normalizeArchiveRecording(identifier, payload).tracks[0].id)
      expect(await resolve({ recordingId: identifier, trackId: id })).not.toBeNull()
    }
    finishOld(new Response(new ReadableStream({ cancel: oldProcessed })))
    await processed
    expect(await resolve(identity)).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(7)
  })

  it('aborts upstream only after all waiters cancel and permits a fresh restricted lookup', async () => {
    vi.resetModules()
    let upstreamSignal: AbortSignal | undefined
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce((_input, init) => {
        upstreamSignal = init?.signal ?? undefined
        return new Promise((_resolve, reject) => {
          upstreamSignal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
      })
      .mockResolvedValueOnce(Response.json({ ...fixture, metadata: { ...fixture.metadata, access: 'restricted', 'access-restricted-item': true } }))
    vi.stubGlobal('fetch', fetchMock)
    const { resolveArchivePlayback: resolve } = await import('../lib/archive/playback-consultation')
    const first = new AbortController()
    const second = new AbortController()
    const left = resolve(identity, { signal: first.signal })
    const right = resolve(identity, { signal: second.signal })
    first.abort()
    expect(await left).toBeNull()
    expect(upstreamSignal?.aborted).toBe(false)
    second.abort()
    expect(await right).toBeNull()
    expect(upstreamSignal?.aborted).toBe(true)
    expect(await resolve(identity)).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('bounds stalled lookups and releases their capacity on timeout', async () => {
    vi.resetModules()
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>(() => new Promise(() => {}))
    vi.stubGlobal('fetch', fetchMock)
    const { resolveArchivePlayback: resolve } = await import('../lib/archive/playback-consultation')
    const pending = Array.from({ length: 4 }, (_, index) => resolve({ ...identity, recordingId: `stalled-${index}` }))
    expect(await resolve({ ...identity, recordingId: 'stalled-4' })).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await Promise.all(pending)).toEqual([null, null, null, null])
    fetchMock.mockResolvedValueOnce(Response.json(fixture))
    expect(await resolve(identity)).not.toBeNull()
  })

  it('keeps at most four recording metadata entries', async () => {
    vi.resetModules()
    const fetchMock = vi.fn<typeof fetch>(async input => {
      const identifier = new URL(String(input)).pathname.split('/').pop()!
      return Response.json({ ...fixture, metadata: { ...fixture.metadata, identifier } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { resolveArchivePlayback: resolve } = await import('../lib/archive/playback-consultation')
    for (let index = 0; index < 5; index += 1) {
      const identifier = `recording-${index}`
      const payload = { ...fixture, metadata: { ...fixture.metadata, identifier } }
      const id = descriptiveTrackIdentity(normalizeArchiveRecording(identifier, payload).tracks[0].id)
      expect(await resolve({ recordingId: identifier, trackId: id })).not.toBeNull()
    }
    const first = { ...fixture, metadata: { ...fixture.metadata, identifier: 'recording-0' } }
    const firstId = descriptiveTrackIdentity(normalizeArchiveRecording('recording-0', first).tracks[0].id)
    await resolve({ recordingId: 'recording-0', trackId: firstId })
    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it.each([
    { ...fixture, metadata: { ...fixture.metadata, access: 'restricted', 'access-restricted-item': true } },
    { ...fixture, metadata: { ...fixture.metadata, access: 'unknown' } },
    { ...fixture, metadata: { ...fixture.metadata, private: null } },
    { ...fixture, is_dark: true },
    { ...fixture, metadata: { ...fixture.metadata, is_dark: true } },
    { ...fixture, metadata: { ...fixture.metadata, collection: ['other'] } },
    { ...fixture, files: [original, { ...derivative, private: 'unknown' }] },
    { ...fixture, files: [original, { ...derivative, original: 'another.flac' }] },
    { ...fixture, files: [original, { ...derivative, name: '../public.mp3' }] },
    { ...fixture, files: [original, derivative, derivative] }
  ])('denies restricted, malformed, or ambiguous metadata', async payload => {
    expect(await resolveArchivePlayback(identity, { getMetadata: async () => payload })).toBeNull()
  })
})