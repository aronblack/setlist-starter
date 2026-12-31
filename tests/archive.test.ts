import { afterEach, describe, expect, it, vi } from 'vitest'
import { ArchiveInputError, ArchiveResponseTooLargeError } from '../lib/archive/errors'
import { createArchiveClient, validateArchiveIdentifier } from '../lib/archive/client'
import type { ArchiveMetadataResponse, ArchiveSearchResponse } from '../lib/archive/types'

const searchResponse: ArchiveSearchResponse = {
  response: { numFound: 1, start: 0, docs: [{ identifier: 'gd1977-05-08.sbd', title: 'Cornell' }] },
  extra: 'preserved'
}

const metadataResponse: ArchiveMetadataResponse = {
  metadata: { identifier: 'gd1977-05-08.sbd', title: 'Cornell', year: 1977 },
  files: [{ name: 'gd77-05-08d1t01.mp3', length: '326.4' }],
  extra: { preserved: true }
}

function response(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } })
}

function getUrl(input: RequestInfo | URL) {
  return input instanceof URL ? input : new URL(input.toString())
}

function mockFetch(result: Response | (() => Promise<Response>)) {
  return vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
    async () => typeof result === 'function' ? result() : result
  )
}

describe('Archive input validation', () => {
  it('accepts known Archive identifiers and rejects path or query syntax', () => {
    expect(validateArchiveIdentifier('gd1977-05-08.sbd.miller.97795.sbeok.flac16'))
      .toBe('gd1977-05-08.sbd.miller.97795.sbeok.flac16')
    for (const identifier of ['../metadata', 'gd/metadata', 'gd?x=1', 'gd#fragment', '..', '']) {
      expect(() => validateArchiveIdentifier(identifier)).toThrow(ArchiveInputError)
    }
  })

  it('rejects invalid bounded search inputs before making requests', async () => {
    const fetch = mockFetch(response(searchResponse))
    const client = createArchiveClient({ fetch })

    await expect(client.search({ query: 'x'.repeat(121) })).rejects.toBeInstanceOf(ArchiveInputError)
    await expect(client.search({ query: 'Cornell', page: 1.5 })).rejects.toBeInstanceOf(ArchiveInputError)
    await expect(client.search({ query: 'Cornell', page: 1001 })).rejects.toBeInstanceOf(ArchiveInputError)
    await expect(client.search({ query: 'Cornell', rows: 0 })).rejects.toBeInstanceOf(ArchiveInputError)
    await expect(client.search({ query: 'Cornell', rows: 101 })).rejects.toBeInstanceOf(ArchiveInputError)
    await expect(client.search({ year: '1996' })).rejects.toBeInstanceOf(ArchiveInputError)
    await expect(client.search({ date: '1977-02-29' })).rejects.toBeInstanceOf(ArchiveInputError)
    await expect(client.search({ year: '1977', date: '1978-12-31' })).rejects.toBeInstanceOf(ArchiveInputError)
    const invalidMetadata = client.getMetadata('../item')
    expect(invalidMetadata).toBeInstanceOf(Promise)
    await expect(invalidMetadata).rejects.toBeInstanceOf(ArchiveInputError)
    await expect(client.getMetadata('gd?item=1')).rejects.toBeInstanceOf(ArchiveInputError)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects timeout settings outside conservative bounds', () => {
    expect(() => createArchiveClient({ timeoutMs: 9 })).toThrow(ArchiveInputError)
    expect(() => createArchiveClient({ timeoutMs: 10001 })).toThrow(ArchiveInputError)
  })
})

describe('Archive client requests', () => {
  it('escapes literal search text, bounds pagination and uses a fixed search URL', async () => {
    const pageTwoResponse: ArchiveSearchResponse = {
      ...searchResponse,
      response: { ...searchResponse.response, start: 20 }
    }
    const fetch = mockFetch(response(pageTwoResponse))
    const client = createArchiveClient({ fetch })

    await expect(client.search({ query: 'Cornell" OR collection:*', page: 2, rows: 20 }))
      .resolves.toEqual(pageTwoResponse)

    const [input, init] = fetch.mock.calls[0]
    const url = getUrl(input)
    expect(url.origin).toBe('https://archive.org')
    expect(url.pathname).toBe('/advancedsearch.php')
    const archiveQuery = url.searchParams.get('q') ?? ''
    expect(archiveQuery).toContain('collection:GratefulDead AND (title:"')
    expect(archiveQuery).toContain('creator:"')
    expect(archiveQuery).toContain('collection\\:')
    expect(archiveQuery).not.toContain(' OR collection:*')
    expect(url.searchParams.get('start')).toBe('20')
    expect(url.searchParams.has('page')).toBe(false)
    expect(url.searchParams.get('rows')).toBe('20')
    expect(url.searchParams.get('output')).toBe('json')
    expect(url.searchParams.getAll('fl[]')).toEqual([
      'identifier', 'title', 'creator', 'date', 'year', 'coverage', 'source', 'collection'
    ])
    expect(url.searchParams.getAll('sort[]')).toEqual(['date asc', 'identifier asc'])
    expect(init).toMatchObject({ method: 'GET', redirect: 'error' })
  })

  it('supports browse with validated year and exact-date ranges', async () => {
    const fetch = mockFetch(response({ response: { numFound: 0, start: 50, docs: [] } }))
    const client = createArchiveClient({ fetch })

    await client.search({ page: 2, rows: 50, year: '1977', date: '1977-05-08' })
    const url = getUrl(fetch.mock.calls[0][0])
    expect(url.searchParams.get('q')).toBe(
      'collection:GratefulDead AND date:[1977-01-01T00\\:00\\:00Z TO 1977-12-31T23\\:59\\:59Z] AND date:[1977-05-08T00\\:00\\:00Z TO 1977-05-08T23\\:59\\:59Z]'
    )
    expect(url.searchParams.get('start')).toBe('50')
    expect(url.searchParams.get('rows')).toBe('50')
  })

  it('uses a description hint and bounded year range only when requested', async () => {
    const fetch = mockFetch(response({ response: { numFound: 0, start: 0, docs: [] } }))
    const client = createArchiveClient({ fetch })
    await client.search({ query: 'Dark Star', year: '1972', yearEnd: '1977', includeDescription: true, rows: 8 })
    const query = getUrl(fetch.mock.calls[0][0]).searchParams.get('q') ?? ''
    expect(query).toContain('description:"Dark Star"')
    expect(query).toContain('1972-01-01')
    expect(query).toContain('1977-12-31')
    await expect(client.search({ year: '1977', yearEnd: '1972' })).rejects.toBeInstanceOf(ArchiveInputError)
    await expect(client.search({ yearEnd: '1977' })).rejects.toBeInstanceOf(ArchiveInputError)
  })

  it('uses the fixed metadata path and preserves raw fields', async () => {
    const fetch = mockFetch(response(metadataResponse))
    const client = createArchiveClient({ fetch })

    await expect(client.getMetadata('gd1977-05-08.sbd')).resolves.toEqual(metadataResponse)

    const [input, init] = fetch.mock.calls[0]
    const url = getUrl(input)
    expect(url.origin).toBe('https://archive.org')
    expect(url.pathname).toBe('/metadata/gd1977-05-08.sbd')
    expect(url.search).toBe('')
    expect(init).toMatchObject({ method: 'GET', redirect: 'error' })
  })

  it('does not retry permanent client errors', async () => {
    const fetch = mockFetch(response({ error: 'missing' }, 404))
    const sleep = vi.fn<(delayMs: number) => Promise<void>>(async () => {})
    const client = createArchiveClient({ fetch, sleep })

    await expect(client.search({ query: 'Cornell' })).rejects.toMatchObject({
      code: 'upstream_http',
      status: 404
    })
    expect(fetch).toHaveBeenCalledOnce()
    expect(sleep).not.toHaveBeenCalled()
  })

  it('retries transient failures with bounded exponential backoff then succeeds', async () => {
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(response({}, 503))
      .mockResolvedValueOnce(response(searchResponse))
    const sleep = vi.fn<(delayMs: number) => Promise<void>>(async () => {})
    const client = createArchiveClient({ fetch, sleep })

    await expect(client.search({ query: 'Cornell' })).resolves.toEqual(searchResponse)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(sleep.mock.calls.map(([delay]) => delay)).toEqual([200])
  })

  it('stops after three failed attempts', async () => {
    const fetch = mockFetch(response({}, 429))
    const sleep = vi.fn<(delayMs: number) => Promise<void>>(async () => {})
    const client = createArchiveClient({ fetch, sleep })

    await expect(client.search({ query: 'Cornell' })).rejects.toMatchObject({
      code: 'rate_limited',
      status: 429
    })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls.map(([delay]) => delay)).toEqual([200, 400])
  })

  it('does not retry a caller-cancelled request', async () => {
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      (_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      })
    )
    const sleep = vi.fn(async () => {})
    const client = createArchiveClient({ fetch, sleep })
    const controller = new AbortController()
    const pending = client.search({ query: 'Cornell' }, controller.signal)
    controller.abort()

    await expect(pending).rejects.toBeInstanceOf(DOMException)
    expect(fetch).toHaveBeenCalledOnce()
    expect(sleep).not.toHaveBeenCalled()
  })
})

describe('Archive response validation and errors', () => {
  afterEach(() => vi.useRealTimers())

  it('accepts streamed search and metadata bodies just below their route limits', async () => {
    const cases = [
      {
        payload: searchResponse,
        limitBytes: 2 * 1024 * 1024,
        request: (client: ReturnType<typeof createArchiveClient>) => client.search({ query: 'Cornell' })
      },
      {
        payload: metadataResponse,
        limitBytes: 8 * 1024 * 1024,
        request: (client: ReturnType<typeof createArchiveClient>) => client.getMetadata('gd1977-05-08.sbd')
      }
    ]

    for (const testCase of cases) {
      const base = JSON.stringify({ ...testCase.payload, padding: '' })
      const body = JSON.stringify({
        ...testCase.payload,
        padding: 'x'.repeat(testCase.limitBytes - 1 - base.length)
      })
      expect(new TextEncoder().encode(body).byteLength).toBe(testCase.limitBytes - 1)
      const fetch = mockFetch(new Response(body, { headers: { 'content-type': 'application/json' } }))
      const client = createArchiveClient({ fetch, sleep: vi.fn(async () => {}) })

      await expect(testCase.request(client)).resolves.toMatchObject(testCase.payload)
      expect(fetch).toHaveBeenCalledOnce()
    }
  })

  it('uses actual streamed bytes rather than Content-Length and cancels oversized bodies without retrying', async () => {
    const limitBytes = 2 * 1024 * 1024
    const smallFetch = mockFetch(new Response(JSON.stringify(searchResponse), {
      headers: { 'content-length': '999999999' }
    }))
    const smallClient = createArchiveClient({ fetch: smallFetch, sleep: vi.fn(async () => {}) })
    await expect(smallClient.search({ query: 'Cornell' })).resolves.toEqual(searchResponse)

    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(limitBytes).fill(65))
        controller.enqueue(new Uint8Array([0xc3, 0xa9]))
      },
      cancel() {
        cancelled = true
        throw new Error('stream cancellation failed')
      }
    })
    const fetch = mockFetch(new Response(body, { headers: { 'content-length': '1' } }))
    const sleep = vi.fn(async () => {})
    const client = createArchiveClient({ fetch, sleep })

    await expect(client.search({ query: 'Cornell' })).rejects.toMatchObject({
      name: 'ArchiveResponseTooLargeError',
      code: 'response_too_large',
      status: 200,
      limitBytes,
      receivedBytes: limitBytes + 2
    })
    expect(fetch).toHaveBeenCalledOnce()
    expect(sleep).not.toHaveBeenCalled()
    expect(cancelled).toBe(true)
  })

  it('applies the larger metadata body limit and rejects an oversized metadata stream', async () => {
    const limitBytes = 8 * 1024 * 1024
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(limitBytes + 1))
      }
    })
    const fetch = mockFetch(new Response(body))
    const client = createArchiveClient({ fetch, sleep: vi.fn(async () => {}) })
    const request = client.getMetadata('gd1977-05-08.sbd')

    await expect(request).rejects.toBeInstanceOf(ArchiveResponseTooLargeError)
    await expect(request).rejects.toMatchObject({
      limitBytes,
      receivedBytes: limitBytes + 1
    })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('times out a stalled response body and cancels each timed-out attempt', async () => {
    vi.useFakeTimers()
    let cancelledBodies = 0
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () => new Response(new ReadableStream<Uint8Array>({
        cancel() {
          cancelledBodies += 1
        }
      }))
    )
    const client = createArchiveClient({ fetch, timeoutMs: 10, sleep: vi.fn(async () => {}) })
    const pending = client.search({ query: 'Cornell' })
    const rejection = expect(pending).rejects.toMatchObject({ code: 'timeout' })
    await vi.advanceTimersByTimeAsync(30)

    await rejection
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(cancelledBodies).toBe(3)
  })

  it('cancels a stalled body on caller abort and preserves the abort reason', async () => {
    let markReadStarted = () => {}
    const readStarted = new Promise<void>(resolve => { markReadStarted = resolve })
    let cancelled = false
    const fetch = mockFetch(new Response(new ReadableStream<Uint8Array>({
      pull() {
        markReadStarted()
      },
      cancel() {
        cancelled = true
      }
    })))
    const client = createArchiveClient({ fetch, sleep: vi.fn(async () => {}) })
    const controller = new AbortController()
    const reason = new Error('caller cancelled')
    const pending = client.search({ query: 'Cornell' }, controller.signal)
    await readStarted
    controller.abort(reason)

    await expect(pending).rejects.toBe(reason)
    expect(fetch).toHaveBeenCalledOnce()
    expect(cancelled).toBe(true)
  })

  it.each([
    ['delay-seconds', '1', 1000],
    ['HTTP-date', 'Tue, 01 Jan 2030 00:00:01 GMT', 1000],
    ['missing', null, 200],
    ['malformed', 'soon', 200],
    ['non-HTTP date syntax', '12/31/2030', 200],
    ['expired HTTP-date', 'Mon, 31 Dec 2029 23:59:59 GMT', 200]
  ])('uses the bounded Retry-After delay for %s', async (_label, retryAfter, expectedDelay) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'))
    const first = new Response('{}', {
      status: 503,
      headers: retryAfter ? { 'retry-after': retryAfter } : undefined
    })
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(response(searchResponse))
    const sleep = vi.fn<(delayMs: number, signal?: AbortSignal) => Promise<void>>(async () => {})
    const client = createArchiveClient({ fetch, sleep })

    await expect(client.search({ query: 'Cornell' })).resolves.toEqual(searchResponse)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(sleep.mock.calls.map(([delay]) => delay)).toEqual([expectedDelay])
  })

  it('does not retry early when Retry-After exceeds a per-delay or aggregate wait budget', async () => {
    const overSingleDelayFetch = mockFetch(new Response('{}', {
      status: 429,
      headers: { 'retry-after': '3' }
    }))
    const overSingleDelaySleep = vi.fn(async () => {})
    const overSingleDelayClient = createArchiveClient({ fetch: overSingleDelayFetch, sleep: overSingleDelaySleep })
    await expect(overSingleDelayClient.search({ query: 'Cornell' })).rejects.toMatchObject({ code: 'rate_limited' })
    expect(overSingleDelayFetch).toHaveBeenCalledOnce()
    expect(overSingleDelaySleep).not.toHaveBeenCalled()

    const overAggregateFetch = mockFetch(new Response('{}', {
      status: 503,
      headers: { 'retry-after': '2' }
    }))
    const overAggregateSleep = vi.fn<(delayMs: number, signal?: AbortSignal) => Promise<void>>(async () => {})
    const overAggregateClient = createArchiveClient({ fetch: overAggregateFetch, sleep: overAggregateSleep })
    await expect(overAggregateClient.search({ query: 'Cornell' })).rejects.toMatchObject({ code: 'upstream_http' })
    expect(overAggregateFetch).toHaveBeenCalledTimes(2)
    expect(overAggregateSleep.mock.calls.map(([delay]) => delay)).toEqual([2000])
  })

  it('aborts a retry delay promptly without making another request', async () => {
    let markSleepStarted: (signal?: AbortSignal) => void = () => {}
    const sleepStarted = new Promise<void>(resolve => {
      markSleepStarted = () => resolve()
    })
    const fetch = mockFetch(response({}, 503))
    const sleep = vi.fn((_delayMs: number, signal?: AbortSignal) => {
      markSleepStarted(signal)
      return new Promise<void>(() => {})
    })
    const client = createArchiveClient({ fetch, sleep })
    const controller = new AbortController()
    const reason = new Error('stop waiting')
    const pending = client.search({ query: 'Cornell' }, controller.signal)
    await sleepStarted
    controller.abort(reason)

    await expect(pending).rejects.toBe(reason)
    expect(fetch).toHaveBeenCalledOnce()
    expect(sleep).toHaveBeenCalledWith(200, controller.signal)
  })

  it('classifies invalid JSON without retrying', async () => {
    const fetch = mockFetch(new Response('{broken', { status: 200 }))
    const client = createArchiveClient({ fetch, sleep: vi.fn(async () => {}) })

    await expect(client.search({ query: 'Cornell' })).rejects.toMatchObject({ code: 'invalid_json', status: 200 })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it.each([
    [{ response: { numFound: '1', start: 0, docs: [] } }, 'search'],
    [{ metadata: [], files: [] }, 'metadata'],
    [{ metadata: {}, files: 'not-an-array' }, 'metadata']
  ])('rejects malformed %s envelopes without retrying', async (payload, kind) => {
    const fetch = mockFetch(response(payload))
    const client = createArchiveClient({ fetch, sleep: vi.fn(async () => {}) })
    const request = kind === 'search'
      ? client.search({ query: 'Cornell' })
      : client.getMetadata('gd1977-05-08.sbd')

    await expect(request).rejects.toMatchObject({ code: 'invalid_response', status: 200 })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('classifies network failures and retries up to the attempt limit', async () => {
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () => { throw new TypeError('connection failed') }
    )
    const client = createArchiveClient({ fetch, sleep: vi.fn(async () => {}) })

    await expect(client.getMetadata('gd1977-05-08.sbd')).rejects.toMatchObject({
      name: 'ArchiveUpstreamError',
      code: 'network'
    })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('times out each attempt and reports the timeout category', async () => {
    vi.useRealTimers()
    const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      (_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      })
    )
    const client = createArchiveClient({ fetch, timeoutMs: 10, sleep: vi.fn(async () => {}) })

    await expect(client.search({ query: 'Cornell' })).rejects.toMatchObject({ code: 'timeout' })
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})