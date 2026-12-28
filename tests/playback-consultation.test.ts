import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { descriptiveTrackIdentity } from '../lib/archive/item-service'
import { normalizeArchiveRecording } from '../lib/archive/normalize'
import { consultArchivePlayback, parseConsultationIdentity } from '../lib/archive/playback-consultation'
import type { ArchiveMetadataResponse } from '../lib/archive/types'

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
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('server-only playback consultation', () => {
  it.each([undefined, 'disabled', 'invalid', 'INSPECT'])('does not fetch in mode %s', async mode => {
    const getMetadata = vi.fn<(identifier: string, signal?: AbortSignal) => Promise<ArchiveMetadataResponse>>().mockResolvedValue(fixture)
    expect(await consultArchivePlayback(identity, { mode, getMetadata })).toEqual({ authorization: 'deny', inspection: 'unavailable' })
    expect(getMetadata).not.toHaveBeenCalled()
  })

  it('matches the existing opaque identity but never grants the technical candidate', async () => {
    const getMetadata = vi.fn<(identifier: string, signal?: AbortSignal) => Promise<ArchiveMetadataResponse>>().mockResolvedValue(fixture)
    expect(await consultArchivePlayback(identity, { mode: 'inspect', getMetadata })).toEqual({ authorization: 'deny', inspection: 'candidate' })
    expect(getMetadata).toHaveBeenCalledOnce()
    expect(getMetadata.mock.calls[0][0]).toBe(recordingId)
    const wrongIdentity = { ...identity, trackId: `archive-sha256:${'0'.repeat(64)}` }
    expect(await consultArchivePlayback(wrongIdentity, { mode: 'inspect', getMetadata })).toEqual({ authorization: 'deny', inspection: 'unavailable' })
  })

  it.each([
    { ...fixture, metadata: { ...fixture.metadata, identifier: 'different' } },
    { ...fixture, metadata: { ...fixture.metadata, private: true } },
    { ...fixture, metadata: { ...fixture.metadata, access: 'invalid' } },
    { ...fixture, metadata: { ...fixture.metadata, collection: ['stream_only'] } },
    { ...fixture, private: true },
    { ...fixture, metadata: { ...fixture.metadata, unknown_restriction: true } },
    { ...fixture, files: [original, original] },
    { ...fixture, files: [{ ...original, private: 'true' }] },
    { ...fixture, files: [{ ...original, private: 'unexpected' }] },
    { ...fixture, files: [{ ...original, access: 'private' }] },
    { ...fixture, files: [{ ...original, source: 'derivative', original: 'private.flac' }] },
    { ...fixture, files: [original, { name: 'private.flac', source: 'original', private: 'true' }] },
    { ...fixture, files: [{ ...original, name: '../unsafe.mp3' }] },
    { ...fixture, files: [{ source: 'original' }] },
    { ...fixture, files: Array.from({ length: 501 }, (_, index) => ({ name: `file-${index}.mp3` })) }
  ])('does not classify malformed, duplicate, or private metadata as a candidate', async payload => {
    const result = await consultArchivePlayback(identity, { mode: 'inspect', getMetadata: async () => payload })
    expect(result.authorization).toBe('deny')
    expect(result.inspection).not.toBe('candidate')
    expect(JSON.stringify(result)).not.toMatch(/\.mp3|\.flac|https?:/)
  })

  it('does not infer lineage for a matched derivative', async () => {
    const payload = { ...fixture, files: [
      { name: 'private.flac', source: 'original', private: 'true' },
      { name: 'public.mp3', source: 'derivative', original: 'private.flac', private: 'false' }
    ] }
    const normalized = normalizeArchiveRecording(recordingId, payload)
    const derivativeIdentity = { recordingId, trackId: descriptiveTrackIdentity(normalized.tracks[0].id) }
    expect(await consultArchivePlayback(derivativeIdentity, { mode: 'inspect', getMetadata: async () => payload }))
      .toEqual({ authorization: 'deny', inspection: 'indeterminate' })
  })

  it('sanitizes upstream failures and rejects extra or malformed identities', async () => {
    expect(await consultArchivePlayback(identity, { mode: 'inspect', getMetadata: async () => { throw new Error('https://secret.test/private.mp3') } }))
      .toEqual({ authorization: 'deny', inspection: 'unavailable' })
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

  it('defaults to no fetch and only returns generic denial', async () => {
    vi.stubEnv('ARCHIVE_PLAYBACK_CONSULTATION_MODE', '')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const response = await post(makeRequest(identity))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ authorization: 'deny', availability: 'unavailable' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not inspect on the public endpoint even when inspect is configured', async () => {
    vi.stubEnv('ARCHIVE_PLAYBACK_CONSULTATION_MODE', 'inspect')
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(fixture), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const response = await post(makeRequest(identity))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await response.json()).toEqual({ authorization: 'deny', availability: 'unavailable' })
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

  it('does not contact an upstream that could return private error details', async () => {
    vi.stubEnv('ARCHIVE_PLAYBACK_CONSULTATION_MODE', 'inspect')
    const fetchMock = vi.fn(async () => new Response('private https://secret.test/file.mp3', { status: 403 }))
    vi.stubGlobal('fetch', fetchMock)
    const response = await post(makeRequest(identity))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ authorization: 'deny', availability: 'unavailable' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('bounds requests per process without trusting client headers', async () => {
    vi.stubEnv('ARCHIVE_PLAYBACK_CONSULTATION_MODE', '')
    for (let count = 0; count < 20; count += 1) expect((await post(makeRequest(identity))).status).toBe(200)
    expect((await post(makeRequest(identity, { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' }))).status).toBe(429)
  })
})