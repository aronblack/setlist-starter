import { afterEach, describe, expect, it, vi } from 'vitest'
import cornellCapture from './fixtures/archive/archive-cornell.compact.json'
import soundboardCapture from './fixtures/archive/archive-soundboard.compact.json'
import { getArchiveItem } from '../lib/archive/item-service'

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

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('getArchiveItem', () => {
  it('projects Cornell as 22 ordered logical descriptions without source file details', async () => {
    const fetchMock = stubFetch(jsonResponse(cornellCapture))
    const result = await getArchiveItem(cornellIdentifier)

    expect(result).toMatchObject({
      ok: true,
      recording: {
        identifier: cornellIdentifier,
        title: 'Grateful Dead Live at Barton Hall on 1977-05-08',
        itemUrl: `https://archive.org/details/${cornellIdentifier}`
      },
      availability: 'stream_only'
    })
    if (!result.ok) throw new Error('Expected the Cornell recording to be returned')
    expect(result.tracks).toHaveLength(22)
    expect(result.tracks[0]).toEqual({
      title: 'Tuning',
      discNumber: null,
      trackNumber: 1,
      durationSeconds: 40,
      order: 1
    })
    expect(result.tracks.map(track => track.order)).toEqual(Array.from({ length: 22 }, (_, index) => index + 1))
    expect(fetchMock.mock.calls[0][1]?.cache).toBe('no-store')
    expect(JSON.stringify(result)).not.toMatch(/filename|format|playback|download|gd77-05-08s1t01/)
  })

  it('redacts the soundboard fixture when item-level access restriction is set', async () => {
    stubFetch(jsonResponse(soundboardCapture))
    const result = await getArchiveItem(soundboardIdentifier)

    expect(result).toEqual({
      ok: true,
      recording: {
        identifier: soundboardIdentifier,
        itemUrl: `https://archive.org/details/${soundboardIdentifier}`
      },
      availability: 'restricted',
      tracks: []
    })
  })

  it.each([
    ['restricted', { access_status: 'restricted' }, 'restricted'],
    ['private', { access_status: 'private' }, 'restricted'],
    ['ambiguous', { access_status: 'ambiguous' }, 'ambiguous'],
    ['unavailable', { access_status: 'unavailable' }, 'unavailable']
  ] as const)('redacts %s metadata and track descriptions', async (_label, access, availability) => {
    stubFetch(jsonResponse({
      metadata: { title: 'Sensitive title', venue: 'Sensitive venue', ...access },
      files: [{ name: 'sensitive-track.mp3', title: 'Sensitive track', track: '1' }]
    }))
    const result = await getArchiveItem('restricted-item')

    expect(result).toEqual({
      ok: true,
      recording: {
        identifier: 'restricted-item',
        itemUrl: 'https://archive.org/details/restricted-item'
      },
      availability,
      tracks: []
    })
  })

  it('treats missing records as not found and rejects invalid identifiers before fetching', async () => {
    const fetchMock = stubFetch(jsonResponse({ metadata: { access_status: 'missing' } }))
    expect(await getArchiveItem(null)).toMatchObject({ ok: false, status: 400, code: 'missing_id' })
    expect(await getArchiveItem('../metadata')).toMatchObject({ ok: false, status: 400, code: 'invalid_id' })
    expect(await getArchiveItem('missing-item')).toMatchObject({ ok: false, status: 404, code: 'not_found' })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('returns no compatible audio as a distinct non-playable state', async () => {
    stubFetch(jsonResponse({ metadata: { title: 'Metadata only' }, files: [{ name: 'track.wav' }] }))
    const result = await getArchiveItem('metadata-only')

    expect(result).toMatchObject({ ok: true, availability: 'no_compatible_audio', tracks: [] })
  })

  it.each([
    ['malformed JSON', () => new Response('{', { status: 200 }), 502, 'invalid_archive_response'],
    ['malformed envelope', () => jsonResponse({ files: [] }), 502, 'invalid_archive_response'],
    ['upstream denial', () => jsonResponse({ error: 'forbidden' }, 403), 502, 'invalid_archive_response'],
    ['upstream missing', () => jsonResponse({ error: 'missing' }, 404), 404, 'not_found'],
    ['rate limiting', () => new Response('{}', { status: 429, headers: { 'retry-after': '10' } }), 503, 'archive_unavailable'],
    ['upstream outage', () => new Response('{}', { status: 503, headers: { 'retry-after': '10' } }), 503, 'archive_unavailable']
  ])('sanitizes %s errors', async (_label, makeResponse, status, code) => {
    stubFetch(async () => makeResponse())
    expect(await getArchiveItem('failure-item')).toMatchObject({ ok: false, status, code })
  })

  it('maps a timeout to 504 without exposing exception details', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const pending = getArchiveItem('slow-item')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await pending).toEqual({
      ok: false,
      status: 504,
      code: 'archive_timeout',
      message: 'The Archive request timed out'
    })
  })
})