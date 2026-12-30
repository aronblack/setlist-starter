import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import cornellCapture from './fixtures/archive/archive-cornell.compact.json'
import soundboardCapture from './fixtures/archive/archive-soundboard.compact.json'
import { GET } from '../app/api/item/route'

const cornellIdentifier = 'gd1977-05-08.137572.mtx-2aud.dusborne.flac16'
const soundboardIdentifier = 'gd66-10-07.sbd.unknown.14102.sbeok.shnf'

function stubFetch(result: Response | (() => Promise<Response>)) {
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
    typeof result === 'function' ? result() : result
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

function request(identifier?: string) {
  const url = new URL('https://setlist.example/api/item')
  if (identifier !== undefined) url.searchParams.set('id', identifier)
  return GET(new NextRequest(url))
}

async function getBody(response: Response) {
  return response.json() as Promise<Record<string, unknown>>
}

function expectNoStore(response: Response) {
  expect(response.headers.get('cache-control')).toBe('no-store')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('GET /api/item', () => {
  it('rejects missing and invalid identifiers without making an Archive request', async () => {
    const fetchMock = stubFetch(jsonResponse({ metadata: {} }))

    const missing = await request()
    expect(missing.status).toBe(400)
    expect(await getBody(missing)).toEqual({
      error: { code: 'missing_id', message: 'An Archive identifier is required' }
    })
    expectNoStore(missing)

    const invalid = await request('../metadata')
    expect(invalid.status).toBe(400)
    expect(await getBody(invalid)).toEqual({
      error: { code: 'invalid_id', message: 'The Archive identifier is invalid' }
    })
    expectNoStore(invalid)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns a safe Cornell projection with stream-only availability and no media details', async () => {
    const fetchMock = stubFetch(jsonResponse(cornellCapture))
    const response = await request(cornellIdentifier)
    const body = await getBody(response)
    const result = body as {
      recording: Record<string, unknown>
      availability: string
      tracks: Array<Record<string, unknown>>
    }

    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(result).toMatchObject({
      recording: {
        identifier: cornellIdentifier,
        title: 'Grateful Dead Live at Barton Hall on 1977-05-08',
        artist: null,
        date: null,
        venue: null,
        location: null,
        source: null,
        attribution: null,
        itemUrl: `https://archive.org/details/${cornellIdentifier}`
      },
      availability: 'stream_only'
    })
    expect(Object.keys(result.recording).sort()).toEqual([
      'artist', 'attribution', 'date', 'identifier', 'itemUrl', 'location', 'source', 'title', 'venue'
    ])
    expect(result.tracks).toHaveLength(22)
    expect(result.tracks[0]).toEqual({
      title: 'Tuning',
      discNumber: null,
      trackNumber: 1,
      durationSeconds: 40,
      order: 1
    })
    expect(result.tracks.every(track => Object.keys(track).sort().join(',') ===
      'discNumber,durationSeconds,order,title,trackNumber'
    )).toBe(true)
    expect(fetchMock.mock.calls[0][1]?.cache).toBe('no-store')
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(JSON.stringify(body)).not.toMatch(/filename|selectedFormat|playback|download|gd77-05-08s1t01/)
    expect(JSON.stringify(body)).not.toContain('archive.org/download')
  })

  it('returns the public stream-only soundboard descriptions without media details', async () => {
    stubFetch(jsonResponse(soundboardCapture))
    const response = await request(soundboardIdentifier)
    const body = await getBody(response)

    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(body).toMatchObject({ recording: { identifier: soundboardIdentifier }, availability: 'stream_only' })
    const tracks = body.tracks as Array<Record<string, unknown>>
    expect(tracks).toHaveLength(3)
    expect(tracks[0].title).toBe('Cream Puff War')
    expect(JSON.stringify(tracks)).not.toMatch(/\.shn|\.mp3|\.ogg/i)
  })

  it.each([
    ['restricted', { access_status: 'restricted' }, 'restricted'],
    ['private', { access_status: 'private' }, 'restricted'],
    ['unavailable', { access_status: 'unavailable' }, 'unavailable'],
    ['ambiguous', { access_status: 'ambiguous' }, 'ambiguous'],
    ['explicit access-restricted item', { 'access-restricted-item': 'true' }, 'restricted'],
    ['malformed item restriction', { access_status: 'public', 'access-restricted-item': 'yes' }, 'ambiguous']
  ] as const)('redacts %s metadata and tracks', async (_label, metadata, availability) => {
    stubFetch(jsonResponse({
      metadata: { title: 'Sensitive title', venue: 'Sensitive venue', ...metadata },
      files: [{ name: 'track.mp3', title: 'Sensitive track', track: '1' }]
    }))
    const response = await request('restricted-item')

    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await getBody(response)).toEqual({
      recording: {
        identifier: 'restricted-item',
        itemUrl: 'https://archive.org/details/restricted-item'
      },
      availability,
      tracks: []
    })
  })

  it('returns an empty track list when there is no compatible audio', async () => {
    stubFetch(jsonResponse({ metadata: { title: 'Metadata only' }, files: [] }))
    const response = await request('metadata-only')

    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await getBody(response)).toMatchObject({ availability: 'no_compatible_audio', tracks: [] })
  })

  it('marks compatible tracks unverified when metadata does not establish access permission', async () => {
    stubFetch(jsonResponse({
      metadata: { identifier: 'unverified-item', title: 'Unverified recording' },
      files: [{ name: 'track.mp3', source: 'original', title: 'Track', track: '1' }]
    }))
    const response = await request('unverified-item')

    expect(response.status).toBe(200)
    expectNoStore(response)
    expect(await getBody(response)).toMatchObject({
      availability: 'unverified',
      tracks: [{ title: 'Track', trackNumber: 1 }]
    })
  })

  it.each([
    ['upstream 404', () => jsonResponse({ error: 'not found' }, 404), 404, 'not_found'],
    ['explicit missing access status', () => jsonResponse({ metadata: { access_status: 'missing' } }), 404, 'not_found'],
    ['upstream 403', () => jsonResponse({ error: 'forbidden' }, 403), 502, 'invalid_archive_response'],
    ['malformed JSON', () => new Response('{', { status: 200 }), 502, 'invalid_archive_response'],
    ['malformed envelope', () => jsonResponse({ files: [] }), 502, 'invalid_archive_response'],
    ['rate limiting', () => new Response('{}', { status: 429, headers: { 'retry-after': '10' } }), 503, 'archive_unavailable'],
    ['upstream server error', () => new Response('{}', { status: 503, headers: { 'retry-after': '10' } }), 503, 'archive_unavailable']
  ])('maps %s to a sanitized response', async (_label, makeResponse, status, code) => {
    stubFetch(async () => makeResponse())
    const response = await request('test-item')

    expect(response.status).toBe(status)
    expectNoStore(response)
    expect(await getBody(response)).toEqual({
      error: {
        code,
        message: status === 404
          ? 'The Archive item was not found'
          : status === 503
            ? 'The Archive service is temporarily unavailable'
            : 'The Archive returned an invalid response'
      }
    })
  })

  it('maps a typed Archive timeout to 504', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const pending = request('slow-item')
    await vi.advanceTimersByTimeAsync(20_000)
    const response = await pending

    expect(response.status).toBe(504)
    expectNoStore(response)
    expect(await getBody(response)).toEqual({
      error: { code: 'archive_timeout', message: 'The Archive request timed out' }
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('returns a deterministic sanitized 500 for an unexpected request failure', async () => {
    const requestWithBrokenUrl = {
      get url(): string {
        throw new Error('private internal detail')
      }
    } as NextRequest
    const response = await GET(requestWithBrokenUrl)

    expect(response.status).toBe(500)
    expectNoStore(response)
    expect(await getBody(response)).toEqual({
      error: { code: 'internal_error', message: 'Unable to process this request' }
    })
  })
})