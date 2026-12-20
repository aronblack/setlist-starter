import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const cacheMocks = vi.hoisted(() => ({
  get: vi.fn<(key: string) => Promise<unknown>>(async () => null),
  set: vi.fn<(key: string, value: unknown, options: { ex: number }) => Promise<unknown>>(async () => undefined)
}))

vi.mock('@/lib/kv', () => ({ default: cacheMocks }))

import { GET } from '../app/api/search/route'

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

function archiveResponse(total: number, start = 0, docs: unknown[] = []) {
  return { responseHeader: { status: 0, params: { q: 'captured request metadata' } }, response: { numFound: total, start, docs } }
}

function archiveDocument(identifier = 'gd1977-05-08.sbd') {
  return {
    identifier,
    title: 'Grateful Dead Live at Barton Hall',
    year: '1977',
    date: '1977-05-08',
    coverage: 'Barton Hall',
    creator: 'Grateful Dead',
    source: 'Soundboard',
    collection: ['GratefulDead'],
    files: [{ name: 'must-not-be-returned.mp3' }],
    secret: 'must-not-be-returned'
  }
}

function stubFetch(result: Response | ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>)) {
  const fetchMock = vi.fn<typeof fetch>(async (input, init) =>
    typeof result === 'function' ? result(input, init) : result
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function request(query = '') {
  const url = new URL(`https://setlist.example/api/search${query ? `?${query}` : ''}`)
  return GET(new NextRequest(url))
}

async function body(response: Response) {
  return response.json() as Promise<Record<string, unknown>>
}

beforeEach(() => {
  cacheMocks.get.mockReset().mockResolvedValue(null)
  cacheMocks.set.mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('GET /api/search', () => {
  it('browses without text and returns a safe projection plus compatible pagination fields', async () => {
    const fetchMock = stubFetch(jsonResponse(archiveResponse(1, 0, [archiveDocument()])))
    const response = await request()
    const payload = await body(response)
    const [input] = fetchMock.mock.calls[0]
    const url = input instanceof URL ? input : new URL(input.toString())

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(payload).toEqual({
      items: [{
        identifier: 'gd1977-05-08.sbd',
        title: 'Grateful Dead Live at Barton Hall',
        year: '1977',
        date: '1977-05-08',
        venue: 'Barton Hall',
        artist: 'Grateful Dead',
        location: null,
        source: 'Soundboard',
        collectionInfo: ['GratefulDead']
      }],
      nextPage: null,
      page: 1,
      pageSize: 50,
      total: 1
    })
    expect(url.searchParams.get('q')).toBe('collection:GratefulDead')
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(JSON.stringify(payload)).not.toContain('must-not-be-returned')
    expect(JSON.stringify(payload)).not.toContain('debug')
    expect(cacheMocks.set).toHaveBeenCalledOnce()
  })

  it('requests Archive results in stable date and identifier order', async () => {
    const fetchMock = stubFetch(jsonResponse(archiveResponse(0)))
    const response = await request('nocache=1')
    const [input] = fetchMock.mock.calls[0]
    const url = input instanceof URL ? input : new URL(input.toString())

    expect(response.status).toBe(200)
    expect(url.searchParams.getAll('sort[]')).toEqual(['date asc', 'identifier asc'])
  })

  it.each([
    ['text alias', 'term=Cornell', 'title:"Cornell"'],
    ['year', 'year=1977', 'date:[1977-01-01T00\\:00\\:00Z TO 1977-12-31T23\\:59\\:59Z]'],
    ['exact date', 'date=1977-05-08', 'date:[1977-05-08T00\\:00\\:00Z TO 1977-05-08T23\\:59\\:59Z]'],
    ['combined filters', 'q=Cornell&year=1977&date=1977-05-08', 'date:[1977-05-08T00\\:00\\:00Z TO 1977-05-08T23\\:59\\:59Z]']
  ])('supports %s as a collection-constrained request', async (_label, params, expectedClause) => {
    const fetchMock = stubFetch(jsonResponse(archiveResponse(0)))
    const response = await request(params)
    const [input] = fetchMock.mock.calls[0]
    const url = input instanceof URL ? input : new URL(input.toString())
    const generatedQuery = url.searchParams.get('q') ?? ''

    expect(response.status).toBe(200)
    expect(generatedQuery).toContain('collection:GratefulDead')
    expect(generatedQuery).toContain(expectedClause)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('escapes user text as a literal recording-metadata search and never searches unverified track titles', async () => {
    const fetchMock = stubFetch(jsonResponse(archiveResponse(0)))
    await request('q=Cornell%22%20OR%20collection%3A%2A')
    const [input] = fetchMock.mock.calls[0]
    const url = input instanceof URL ? input : new URL(input.toString())
    const query = url.searchParams.get('q') ?? ''

    expect(query).toContain('title:"')
    expect(query).toContain('creator:"')
    expect(query).toContain('coverage:"')
    expect(query).toContain('source:"')
    expect(query).toContain('collection\\:')
    expect(query).not.toContain(' OR collection:*')
    expect(query).not.toContain('files')
  })

  it.each([
    [1, 100, 50, 2],
    [2, 101, 50, 3],
    [3, 101, 1, null],
    [1000, 9, 0, null],
    [1, 0, 0, null]
  ])('computes pagination for page %i with %i results', async (page, total, count, nextPage) => {
    const start = (page - 1) * 50
    const docs = Array.from({ length: count }, (_, index) => archiveDocument(`gd-result-${start + index}`))
    stubFetch(jsonResponse(archiveResponse(total, start, docs)))
    const response = await request(`page=${page}&nocache=1`)
    const payload = await body(response)

    expect(response.status).toBe(200)
    expect(payload).toMatchObject({ page, pageSize: 50, total, nextPage })
    expect(payload.items).toHaveLength(count)
  })

  it('rejects invalid filters before consulting cache or Archive', async () => {
    const fetchMock = stubFetch(jsonResponse(archiveResponse(0)))
    const invalidQueries = [
      'year=1996',
      'year=1977%20OR%20collection%3A%2A',
      'date=1977-02-29',
      'date=1978-12-31&year=1977',
      'page=1.5',
      'page=1001',
      `q=${'x'.repeat(121)}`
    ]

    for (const query of invalidQueries) {
      const response = await request(query)
      expect(response.status).toBe(400)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect((await body(response)).error).toBeDefined()
    }

    expect(fetchMock).not.toHaveBeenCalled()
    expect(cacheMocks.get).not.toHaveBeenCalled()
  })

  it('sorts same-page ties deterministically and rejects invalid Archive identifiers', async () => {
    const docs = [archiveDocument('gd-z'), archiveDocument('gd-a')]
    stubFetch(jsonResponse(archiveResponse(2, 0, docs)))
    const response = await request('nocache')
    expect((await body(response)).items).toMatchObject([
      { identifier: 'gd-a' },
      { identifier: 'gd-z' }
    ])

    stubFetch(jsonResponse(archiveResponse(1, 0, [archiveDocument('../metadata')])))
    const invalid = await request('nocache')
    expect(invalid.status).toBe(502)
    expect((await body(invalid)).error).toEqual({
      code: 'invalid_archive_response',
      message: 'The Archive returned an invalid response'
    })
    expect(cacheMocks.set).not.toHaveBeenCalled()
  })

  it('uses cached projected successes and separates keys by normalized search parameters', async () => {
    const cachedPayload = {
      items: [], nextPage: null, page: 1, pageSize: 50, total: 0
    }
    cacheMocks.get.mockResolvedValueOnce(cachedPayload)
    const fetchMock = stubFetch(() => Promise.resolve(jsonResponse(archiveResponse(0))))
    const cached = await request('q=Cornell')
    expect(await body(cached)).toEqual(cachedPayload)
    expect(fetchMock).not.toHaveBeenCalled()

    await request('q=Cornell')
    await request('q=Veneta')
    const keys = cacheMocks.get.mock.calls.map(([key]) => key)
    expect(keys[0]).toContain('archive:search:v4:')
    expect(keys[1]).not.toBe(keys[2])
  })

  it('fails open when Redis reads and writes fail and caches only successful responses for 24 hours', async () => {
    cacheMocks.get.mockRejectedValueOnce(new Error('redis unavailable'))
    cacheMocks.set.mockRejectedValueOnce(new Error('redis unavailable'))
    const fetchMock = stubFetch(jsonResponse(archiveResponse(0)))
    const response = await request('q=Cornell')

    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(cacheMocks.set).toHaveBeenCalledWith(expect.stringContaining('archive:search:v4:'), expect.objectContaining({
      items: [], page: 1, pageSize: 50, total: 0
    }), { ex: 86400 })
  })

  it('maps malformed upstream responses to 502 and does not cache them', async () => {
    stubFetch(jsonResponse(archiveResponse(1, 50, [])))
    const response = await request('nocache=1')

    expect(response.status).toBe(502)
    expect(await body(response)).toEqual({
      error: { code: 'invalid_archive_response', message: 'The Archive returned an invalid response' }
    })
    expect(cacheMocks.set).not.toHaveBeenCalled()
  })

  it.each([429, 503])('maps Archive HTTP %i to temporary unavailability', async status => {
    vi.useFakeTimers()
    stubFetch(() => Promise.resolve(new Response('{}', { status, headers: { 'retry-after': '0' } })))
    const pending = request('nocache=1')
    await vi.runAllTimersAsync()
    const response = await pending

    expect(response.status).toBe(503)
    expect(await body(response)).toEqual({
      error: { code: 'archive_unavailable', message: 'The Archive service is temporarily unavailable' }
    })
  })

  it('maps an Archive timeout to 504 without converting it into an empty success', async () => {
    vi.useFakeTimers()
    stubFetch((_input: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    }))
    const pending = request('nocache=1')
    await vi.advanceTimersByTimeAsync(20_000)
    const response = await pending

    expect(response.status).toBe(504)
    expect(await body(response)).toEqual({
      error: { code: 'archive_timeout', message: 'The Archive request timed out' }
    })
    expect(cacheMocks.set).not.toHaveBeenCalled()
  })

  it('returns a sanitized no-store 500 for unexpected internal errors', async () => {
    const req = new NextRequest(new URL('https://setlist.example/api/search'))
    Object.defineProperty(req, 'nextUrl', {
      configurable: true,
      get: () => { throw new Error('unexpected internal failure') }
    })

    const response = await GET(req)
    const payload = await body(response)

    expect(response.status).toBe(500)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(payload).toMatchObject({ error: { code: 'internal_error' } })
    expect(JSON.stringify(payload)).not.toContain('unexpected internal failure')
  })
})
