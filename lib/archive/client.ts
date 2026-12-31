import { ArchiveInputError, ArchiveResponseTooLargeError, ArchiveUpstreamError } from './errors'
import type { ArchiveMetadataResponse, ArchiveSearchResponse } from './types'

const ARCHIVE_ORIGIN = 'https://archive.org'
const MAX_QUERY_LENGTH = 120
const MAX_PAGE = 1000
const MAX_ROWS = 100
const DEFAULT_ROWS = 50
const MAX_ATTEMPTS = 3
const BASE_BACKOFF_MS = 200
const MAX_RETRY_WAIT_MS = 2000
const MAX_TOTAL_RETRY_WAIT_MS = 3000
const SEARCH_RESPONSE_LIMIT_BYTES = 2 * 1024 * 1024
const METADATA_RESPONSE_LIMIT_BYTES = 8 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 5000
const MIN_TIMEOUT_MS = 10
const MAX_TIMEOUT_MS = 10000

export interface ArchiveSearchParams {
  query?: string
  page?: number
  rows?: number
  year?: string
  yearEnd?: string
  date?: string
  includeDescription?: boolean
}

export interface ArchiveClientOptions {
  fetch?: typeof fetch
  sleep?: (delayMs: number, signal?: AbortSignal) => Promise<void>
  timeoutMs?: number
}

interface ValidatedSearchParams {
  query: string | null
  page: number
  rows: number
  year: string | null
  yearEnd: string | null
  date: string | null
  includeDescription: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function escapeArchiveQuery(query: string) {
  return query
    .replace(/\\/g, '\\\\')
    .replace(/[+\-!(){}\[\]^"~*?:&|]/g, '\\$&')
    .replace(/\//g, '\\/')
}

function validateSearchParams(params: ArchiveSearchParams): ValidatedSearchParams {
  if (!params || (params.query !== undefined && typeof params.query !== 'string')) {
    throw new ArchiveInputError('Search query must be text')
  }

  const query = params.query?.trim() || null
  if (query !== null && query.length > MAX_QUERY_LENGTH) {
    throw new ArchiveInputError(`Search query must contain 1 to ${MAX_QUERY_LENGTH} characters`)
  }

  const year = params.year ?? null
  if (year !== null && (!/^\d{4}$/.test(year) || Number(year) < 1965 || Number(year) > 1995)) {
    throw new ArchiveInputError(`Year must be a four-digit year from 1965 to 1995`)
  }
  const yearEnd = params.yearEnd ?? null
  if (yearEnd !== null && (!year || !/^\d{4}$/.test(yearEnd) || Number(yearEnd) < Number(year) || Number(yearEnd) > 1995)) {
    throw new ArchiveInputError('End year must be from the start year through 1995')
  }

  const date = params.date ?? null
  if (date !== null && !isValidArchiveDate(date)) {
    throw new ArchiveInputError('Date must be a valid YYYY-MM-DD date')
  }
  if (date && year && date.slice(0, 4) !== year) {
    throw new ArchiveInputError('Date must fall within the selected year')
  }

  const page = params.page ?? 1
  const rows = params.rows ?? DEFAULT_ROWS
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    throw new ArchiveInputError(`Page must be an integer from 1 to ${MAX_PAGE}`)
  }
  if (!Number.isInteger(rows) || rows < 1 || rows > MAX_ROWS) {
    throw new ArchiveInputError(`Rows must be an integer from 1 to ${MAX_ROWS}`)
  }

  return { query, page, rows, year, yearEnd, date, includeDescription: params.includeDescription === true }
}

function buildSearchUrl(params: ValidatedSearchParams) {
  const url = new URL('/advancedsearch.php', ARCHIVE_ORIGIN)
  const clauses = ['collection:GratefulDead']
  if (params.query) {
    const escapedQuery = escapeArchiveQuery(params.query)
    const description = params.includeDescription ? ` OR description:"${escapedQuery}"` : ''
    clauses.push(`(title:"${escapedQuery}" OR creator:"${escapedQuery}" OR coverage:"${escapedQuery}" OR source:"${escapedQuery}"${description})`)
  }
  if (params.year) {
    clauses.push(`date:[${params.year}-01-01T00\\:00\\:00Z TO ${params.yearEnd ?? params.year}-12-31T23\\:59\\:59Z]`)
  }
  if (params.date) {
    clauses.push(`date:[${params.date}T00\\:00\\:00Z TO ${params.date}T23\\:59\\:59Z]`)
  }
  url.searchParams.set('q', clauses.join(' AND '))
  for (const field of ['identifier', 'title', 'creator', 'date', 'year', 'coverage', 'source', 'collection']) {
    url.searchParams.append('fl[]', field)
  }
  url.searchParams.append('sort[]', 'date asc')
  url.searchParams.append('sort[]', 'identifier asc')
  url.searchParams.set('rows', String(params.rows))
  url.searchParams.set('start', String((params.page - 1) * params.rows))
  url.searchParams.set('output', 'json')
  return url
}

function buildMetadataUrl(identifier: string) {
  return new URL(`/metadata/${identifier}`, ARCHIVE_ORIGIN)
}

function isValidArchiveDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function validateSearchResponse(value: unknown, status: number, expectedStart: number, rows: number): ArchiveSearchResponse {
  if (!isRecord(value) || !isRecord(value.response)) {
    throw new ArchiveUpstreamError('invalid_response', 'Archive search response has an invalid envelope', status)
  }

  const { numFound, start, docs } = value.response
  if (
    !Number.isSafeInteger(numFound) || (numFound as number) < 0 ||
    !Number.isSafeInteger(start) || start !== expectedStart ||
    !Array.isArray(docs) || docs.length > rows || !docs.every(isRecord)
  ) {
    throw new ArchiveUpstreamError('invalid_response', 'Archive search response has invalid result fields', status)
  }

  return value as unknown as ArchiveSearchResponse
}

function validateMetadataResponse(value: unknown, status: number): ArchiveMetadataResponse {
  if (!isRecord(value) || !isRecord(value.metadata)) {
    throw new ArchiveUpstreamError('invalid_response', 'Archive metadata response has an invalid envelope', status)
  }
  if (value.files !== undefined && (!Array.isArray(value.files) || !value.files.every(isRecord))) {
    throw new ArchiveUpstreamError('invalid_response', 'Archive metadata response has invalid files', status)
  }

  return value as unknown as ArchiveMetadataResponse
}

function isRetryable(error: ArchiveUpstreamError) {
  return error.code === 'timeout' ||
    error.code === 'network' ||
    error.code === 'rate_limited' ||
    (error.code === 'upstream_http' && error.status !== undefined && error.status >= 500)
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted', 'AbortError')
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined

  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) {
    const delayMs = Number(trimmed) * 1000
    return Number.isFinite(delayMs) ? delayMs : Number.MAX_SAFE_INTEGER
  }

  if (!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(trimmed)) {
    return undefined
  }
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return undefined
  return Math.max(0, date - Date.now())
}

async function readBoundedBody(response: Response, limitBytes: number, signal: AbortSignal): Promise<Uint8Array> {
  if (signal.aborted) throw abortReason(signal)
  if (!response.body) return new Uint8Array()

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let receivedBytes = 0
  let cancelled = false
  const cancelReader = () => {
    if (cancelled) return
    cancelled = true
    try {
      void reader.cancel().catch(() => {})
    } catch {}
  }
  const cancelOnAbort = () => cancelReader()
  signal.addEventListener('abort', cancelOnAbort, { once: true })

  try {
    while (true) {
      if (signal.aborted) throw abortReason(signal)
      const { done, value } = await reader.read()
      if (signal.aborted) throw abortReason(signal)
      if (done) break

      receivedBytes += value.byteLength
      if (receivedBytes > limitBytes) {
        cancelReader()
        throw new ArchiveResponseTooLargeError(response.status, limitBytes, receivedBytes)
      }
      chunks.push(value)
    }

    const body = new Uint8Array(receivedBytes)
    let offset = 0
    for (const chunk of chunks) {
      body.set(chunk, offset)
      offset += chunk.byteLength
    }
    return body
  } catch (error) {
    if (signal.aborted) {
      cancelReader()
      throw abortReason(signal)
    }
    throw error
  } finally {
    signal.removeEventListener('abort', cancelOnAbort)
    try {
      reader.releaseLock()
    } catch {}
  }
}

function sleepWithSignal(delayMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal))
      return
    }

    const finish = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    const timeout = setTimeout(finish, delayMs)
    const onAbort = () => {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', onAbort)
      reject(signal ? abortReason(signal) : new DOMException('The operation was aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export class ArchiveClient {
  private readonly fetchImplementation: typeof fetch
  private readonly sleep: (delayMs: number, signal?: AbortSignal) => Promise<void>
  private readonly timeoutMs: number

  constructor(options: ArchiveClientOptions = {}) {
    this.fetchImplementation = options.fetch ?? fetch
    this.sleep = options.sleep ?? sleepWithSignal
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < MIN_TIMEOUT_MS || this.timeoutMs > MAX_TIMEOUT_MS) {
      throw new ArchiveInputError(`Timeout must be an integer from ${MIN_TIMEOUT_MS} to ${MAX_TIMEOUT_MS} milliseconds`)
    }
  }

  async search(params: ArchiveSearchParams, signal?: AbortSignal): Promise<ArchiveSearchResponse> {
    const validatedParams = validateSearchParams(params)
    const expectedStart = (validatedParams.page - 1) * validatedParams.rows
    return this.request(
      buildSearchUrl(validatedParams),
      (value, status) => validateSearchResponse(value, status, expectedStart, validatedParams.rows),
      signal,
      SEARCH_RESPONSE_LIMIT_BYTES
    )
  }

  async getMetadata(identifier: string, signal?: AbortSignal): Promise<ArchiveMetadataResponse> {
    const validatedIdentifier = validateArchiveIdentifier(identifier)
    return this.request(buildMetadataUrl(validatedIdentifier), validateMetadataResponse, signal, METADATA_RESPONSE_LIMIT_BYTES)
  }

  private async request<T>(
    url: URL,
    validate: (value: unknown, status: number) => T,
    signal: AbortSignal | undefined,
    responseLimitBytes: number
  ): Promise<T> {
    let totalRetryWaitMs = 0
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      if (signal?.aborted) throw abortReason(signal)

      const controller = new AbortController()
      let timedOut = false
      const abortFromCaller = () => controller.abort(signal?.reason)
      signal?.addEventListener('abort', abortFromCaller, { once: true })
      const timeout = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, this.timeoutMs)

      let failure: ArchiveUpstreamError | undefined
      let responseStatus: number | undefined
      let retryAfterMs: number | undefined
      try {
        const response = await this.fetchImplementation(url, {
          method: 'GET',
          headers: { accept: 'application/json' },
          redirect: 'error',
          cache: 'no-store',
          signal: controller.signal
        })
        responseStatus = response.status
        if (signal?.aborted || controller.signal.aborted) {
          try {
            void response.body?.cancel().catch(() => {})
          } catch {}
          if (signal?.aborted) throw abortReason(signal)
          throw abortReason(controller.signal)
        }

        if (!response.ok) {
          if (response.status === 429 || response.status >= 500) {
            retryAfterMs = parseRetryAfter(response.headers.get('retry-after'))
          }
          try {
            void response.body?.cancel().catch(() => {})
          } catch {}
          const code = response.status === 429 ? 'rate_limited' : 'upstream_http'
          throw new ArchiveUpstreamError(code, `Archive returned HTTP ${response.status}`, response.status)
        }

        const body = await readBoundedBody(response, responseLimitBytes, controller.signal)
        if (controller.signal.aborted) throw abortReason(controller.signal)
        let payload: unknown
        try {
          payload = JSON.parse(new TextDecoder().decode(body)) as unknown
        } catch {
          throw new ArchiveUpstreamError('invalid_json', 'Archive returned invalid JSON', response.status)
        }
        if (controller.signal.aborted) throw abortReason(controller.signal)
        return validate(payload, response.status)
      } catch (error) {
        if (signal?.aborted) throw abortReason(signal)
        if (error instanceof ArchiveResponseTooLargeError) throw error
        if (error instanceof ArchiveUpstreamError) {
          failure = error
        } else if (timedOut) {
          failure = new ArchiveUpstreamError('timeout', 'Archive request timed out', responseStatus)
        } else {
          failure = new ArchiveUpstreamError('network', 'Archive request failed')
        }
      } finally {
        clearTimeout(timeout)
        signal?.removeEventListener('abort', abortFromCaller)
      }

      if (failure && isRetryable(failure) && attempt < MAX_ATTEMPTS) {
        const exponentialDelayMs = BASE_BACKOFF_MS * (2 ** (attempt - 1))
        const retryDelayMs = Math.max(retryAfterMs ?? 0, exponentialDelayMs)
        if (
          retryDelayMs > MAX_RETRY_WAIT_MS ||
          retryDelayMs > MAX_TOTAL_RETRY_WAIT_MS - totalRetryWaitMs
        ) {
          throw failure
        }
        totalRetryWaitMs += retryDelayMs
        await this.waitForRetry(retryDelayMs, signal)
        continue
      }
      throw failure
    }

    throw new ArchiveUpstreamError('network', 'Archive request failed')
  }

  private async waitForRetry(delayMs: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw abortReason(signal)

    let abortHandler: (() => void) | undefined
    const abortPromise = signal
      ? new Promise<never>((_resolve, reject) => {
        abortHandler = () => reject(abortReason(signal))
        signal.addEventListener('abort', abortHandler, { once: true })
      })
      : undefined

    try {
      if (abortPromise) {
        await Promise.race([this.sleep(delayMs, signal), abortPromise])
      } else {
        await this.sleep(delayMs, signal)
      }
      if (signal?.aborted) throw abortReason(signal)
    } finally {
      if (abortHandler) signal?.removeEventListener('abort', abortHandler)
    }
  }
}

export function validateArchiveIdentifier(identifier: string): string {
  if (typeof identifier !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(identifier)) {
    throw new ArchiveInputError('Archive identifier contains unsupported characters')
  }
  return identifier
}

export function createArchiveClient(options: ArchiveClientOptions = {}) {
  return new ArchiveClient(options)
}