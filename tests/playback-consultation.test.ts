import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { descriptiveTrackIdentity } from '../lib/archive/item-service'
import { normalizeArchiveRecording } from '../lib/archive/normalize'
import { parseConsultationIdentity } from '../lib/archive/playback-consultation'
import type { ArchiveMetadataResponse } from '../lib/archive/types'
import cornellCapture from './fixtures/archive/archive-cornell.compact.json'

const recordingId = 'synthetic-recording'
const original = { name: 'synthetic.mp3', source: 'original', private: 'false', title: 'Synthetic' }
const fixture: ArchiveMetadataResponse = {
  metadata: { identifier: recordingId, access: 'public', 'access-restricted-item': false },
  files: [original]
}
const trackId = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, fixture).tracks[0].id)
const identity = { recordingId, trackId }

function makeRequest(body: unknown, headers: Record<string, string> = { 'content-type': 'application/json' }) {
  return new Request('https://app.test/api/playback/consult', {
    method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body)
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('server-only playback identity validation', () => {
  it('rejects extra or malformed identities', () => {
    for (const value of [null, [], { ...identity, url: 'https://secret.test' }, { ...identity, recordingId: '../private' }, { ...identity, trackId: 'private.mp3' }]) {
      expect(parseConsultationIdentity(value)).toBeNull()
    }
  })
})

describe('POST playback consultation', () => {
  let post: typeof import('../app/api/playback/consult/route').POST

  beforeEach(async () => {
    vi.resetModules()
    post = (await import('../app/api/playback/consult/route')).POST
  })

  it('returns generic denial for an original without an eligible derivative', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(fixture), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const response = await post(makeRequest(identity))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ authorization: 'deny', availability: 'unavailable' })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('returns a source for an explicitly public derivative with permitted item access', async () => {
    const payload = {
      metadata: { identifier: recordingId, collection: ['GratefulDead'], access: 'public', 'access-restricted-item': false },
      files: [
        { name: 'private.flac', source: 'original', private: 'true' },
        { name: 'public.mp3', source: 'derivative', original: 'private.flac', private: 'false' }
      ]
    }
    const derivativeId = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, payload).tracks[0].id)
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(payload), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const response = await post(makeRequest({ recordingId, trackId: derivativeId }))
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(await response.json()).toEqual({ authorization: 'allow', source: { url: 'https://archive.org/download/synthetic-recording/public.mp3' } })
  })

  it('resolves a Cornell streaming derivative using the unmodified captured metadata', async () => {
    const payload = cornellCapture as ArchiveMetadataResponse
    const identifier = payload.metadata!.identifier as string
    const track = normalizeArchiveRecording(identifier, payload).tracks[0]
    const id = descriptiveTrackIdentity(track.id)
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json(payload)))
    const response = await post(makeRequest({ recordingId: identifier, trackId: id }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      authorization: 'allow',
      source: { url: `https://archive.org/download/${identifier}/${encodeURIComponent(track.selectedFilename!)}` }
    })
  })

  it.each([
    { stream_only: false, 'stream-only': true },
    { stream_only: true, 'stream-only': false }
  ])('denies contradictory item evidence at the route %j', async evidence => {
    const payload = {
      metadata: { identifier: recordingId, collection: ['GratefulDead'], access: 'stream_only', 'access-restricted-item': false, ...evidence },
      files: [
        { name: 'private.flac', source: 'original', private: 'true' },
        { name: 'public.mp3', source: 'derivative', original: 'private.flac', private: 'false' }
      ]
    }
    const id = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, payload).tracks[0].id)
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json(payload)))
    expect(await (await post(makeRequest({ recordingId, trackId: id }))).json())
      .toEqual({ authorization: 'deny', availability: 'unavailable' })
  })

  it('allows a single evidenced stream-only flag at the route', async () => {
    const payload = {
      metadata: { identifier: recordingId, collection: ['GratefulDead', 'stream_only'], stream_only: true, 'access-restricted-item': false },
      files: [
        { name: 'private.flac', source: 'original', private: 'true' },
        { name: 'public.mp3', source: 'derivative', original: 'private.flac', private: 'false' }
      ]
    }
    const id = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, payload).tracks[0].id)
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json(payload)))
    expect(await (await post(makeRequest({ recordingId, trackId: id }))).json())
      .toEqual({ authorization: 'allow', source: { url: 'https://archive.org/download/synthetic-recording/public.mp3' } })
  })

  it.each([
    { stream_only: false, 'stream-only': true },
    { stream_only: true, 'stream-only': false }
  ])('denies contradictory file evidence at the route %j', async evidence => {
    const payload = {
      metadata: { identifier: recordingId, collection: ['GratefulDead'], access: 'stream_only', 'access-restricted-item': false },
      files: [
        { name: 'private.flac', source: 'original', private: 'true' },
        { name: 'public.mp3', source: 'derivative', original: 'private.flac', private: 'false', ...evidence }
      ]
    }
    const id = descriptiveTrackIdentity(normalizeArchiveRecording(recordingId, payload).tracks[0].id)
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json(payload)))
    expect(await (await post(makeRequest({ recordingId, trackId: id }))).json())
      .toEqual({ authorization: 'deny', availability: 'unavailable' })
  })

  it('rejects invalid requests and oversized streamed bodies before fetching', async () => {
    vi.stubEnv('ARCHIVE_PLAYBACK_CONSULTATION_MODE', 'inspect')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    for (const request of [
      makeRequest({ ...identity, filename: 'private.mp3' }),
      makeRequest({ ...identity, recordingId: 'https://example.test/a' }),
      makeRequest('x'.repeat(1025)),
      makeRequest(identity, { 'content-type': 'text/plain' }),
      makeRequest(identity, { 'content-type': 'application/json', 'content-length': '2000' })
    ]) {
      const response = await post(request)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ authorization: 'deny', availability: 'unavailable' })
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['timeout', 'abort'])('rejects a stalled valid body on %s without inspecting', async interruption => {
    vi.useFakeTimers()
    try {
      vi.stubEnv('ARCHIVE_PLAYBACK_CONSULTATION_MODE', 'inspect')
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)
      const controller = new AbortController()
      const cancel = vi.fn()
      const body = new ReadableStream<Uint8Array>({
        start(stream) { stream.enqueue(new TextEncoder().encode(JSON.stringify(identity))) },
        cancel
      })
      const request = new Request('https://app.test/api/playback/consult', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body,
        signal: controller.signal, ...{ duplex: 'half' }
      })
      const result = post(request)
      await Promise.resolve()
      if (interruption === 'timeout') await vi.advanceTimersByTimeAsync(3000)
      else controller.abort()
      expect((await result).status).toBe(400)
      expect(cancel).toHaveBeenCalled()
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancels a streamed body as soon as the byte limit is exceeded', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({
      start(stream) { stream.enqueue(new Uint8Array(1025)) },
      cancel
    })
    const request = new Request('https://app.test/api/playback/consult', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body, ...{ duplex: 'half' }
    })
    expect((await post(request)).status).toBe(400)
    expect(cancel).toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not disclose private upstream error details', async () => {
    vi.stubEnv('ARCHIVE_PLAYBACK_CONSULTATION_MODE', 'inspect')
    const fetchMock = vi.fn(async () => new Response('private https://secret.test/file.mp3', { status: 403 }))
    vi.stubGlobal('fetch', fetchMock)
    const response = await post(makeRequest(identity))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ authorization: 'deny', availability: 'unavailable' })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('bounds requests per process without trusting client headers', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response(JSON.stringify(fixture), { status: 200 })))
    for (let count = 0; count < 120; count += 1) expect((await post(makeRequest(identity))).status).toBe(200)
    expect((await post(makeRequest(identity, { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' }))).status).toBe(429)
  })

  it('fails closed in production when distributed protection is unavailable or limited', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { playbackGuard } = await import('../lib/kv')
    const acquire = vi.spyOn(playbackGuard, 'acquire').mockResolvedValueOnce('unavailable').mockResolvedValueOnce('limited')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect((await post(makeRequest(identity))).status).toBe(503)
    expect((await post(makeRequest(identity))).status).toBe(429)
    expect(acquire).toHaveBeenCalledTimes(2)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('releases the production lease after a protected request', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { playbackGuard } = await import('../lib/kv')
    vi.spyOn(playbackGuard, 'acquire').mockResolvedValue('allowed')
    const release = vi.spyOn(playbackGuard, 'release').mockResolvedValue()
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json(fixture)))
    expect((await post(makeRequest(identity))).status).toBe(200)
    expect(release).toHaveBeenCalledOnce()
  })
})