import { parseConsultationIdentity, resolveArchivePlayback } from '@/lib/archive/playback-consultation'
import { randomUUID } from 'node:crypto'
import { playbackGuard } from '@/lib/kv'

export const runtime = 'nodejs'

const maxBodyBytes = 1024
const bodyTimeoutMs = 3000
const maxRequestsPerMinute = 120
const maxConcurrentResolutions = 4
let windowStart = 0
let requestsInWindow = 0
let activeResolutions = 0

function diagnose(stage: string, detail: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV === 'development') console.debug('[archive playback route]', { stage, ...detail })
}

function response(status: number, reason: string) {
  diagnose('response', { status, authorization: 'deny', reason })
  return Response.json({ authorization: 'deny', availability: 'unavailable' }, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  })
}

async function readBody(request: Request): Promise<unknown> {
  if (!request.body) throw new Error('Invalid body')
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let timeout: ReturnType<typeof setTimeout> | undefined
  let timedOut = false
  function checkActive() {
    if (timedOut || request.signal.aborted) throw new Error('Body read interrupted')
  }
  const expired = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      timedOut = true
      void reader.cancel().catch(() => {})
      reject(new Error('Body timeout'))
    }, bodyTimeoutMs)
  })
  const abort = () => { void reader.cancel().catch(() => {}) }
  request.signal.addEventListener('abort', abort, { once: true })
  try {
    while (true) {
      checkActive()
      const { done, value } = await Promise.race([reader.read(), expired])
      checkActive()
      if (done) break
      total += value.byteLength
      if (total > maxBodyBytes) throw new Error('Body too large')
      chunks.push(value)
    }
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    checkActive()
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown
    checkActive()
    return body
  } finally {
    clearTimeout(timeout)
    request.signal.removeEventListener('abort', abort)
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function POST(request: Request) {
  const production = process.env.NODE_ENV === 'production'
  const now = Date.now()
  if (now < windowStart || now - windowStart >= 60_000) {
    windowStart = now
    requestsInWindow = 0
  }
  if (!production) {
    diagnose('redis_guard', { outcome: 'not_used_outside_production' })
    if (requestsInWindow >= maxRequestsPerMinute) return response(429, 'local_rate_limit')
    requestsInWindow += 1
    diagnose('rate_limit', { outcome: 'allowed', requestsInWindow })
  }

  const lease = production ? randomUUID() : null
  if (lease) {
    const protection = await playbackGuard.acquire(lease)
    diagnose('redis_guard', { outcome: protection })
    if (protection !== 'allowed') return response(protection === 'limited' ? 429 : 503, `redis_guard_${protection}`)
  }

  try {
    const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
    const encoding = request.headers.get('content-encoding')
    const length = request.headers.get('content-length')
    if (contentType !== 'application/json' || (encoding && encoding.toLowerCase() !== 'identity') ||
      (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBodyBytes))) {
      return response(400, 'invalid_content_type_encoding_or_length')
    }

    let identity
    try {
      identity = parseConsultationIdentity(await readBody(request))
    } catch (error) {
      const knownReasons = ['Invalid body', 'Body read interrupted', 'Body timeout', 'Body too large']
      const reason = error instanceof Error && knownReasons.includes(error.message) ? error.message : 'invalid_json_or_body'
      return response(400, reason)
    }
    if (!identity || request.signal.aborted) return response(400, request.signal.aborted ? 'request_aborted' : 'invalid_recording_or_track_identity')
    diagnose('request_validation', { outcome: 'accepted' })

    if (activeResolutions >= maxConcurrentResolutions) return response(429, 'local_concurrency_limit')
    activeResolutions += 1
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)])
    try {
      const source = await resolveArchivePlayback(identity, { signal, throwOnFailure: true })
      if (signal.aborted) return response(request.signal.aborted ? 400 : 503, request.signal.aborted ? 'request_aborted' : 'resolution_timed_out')
      if (!source) return response(200, 'resolver_denied')
      diagnose('response', { status: 200, authorization: 'allow' })
      return Response.json({ authorization: 'allow', source }, {
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
      })
    } catch {
      return response(503, 'resolver_failed')
    } finally {
      activeResolutions -= 1
    }
  } finally {
    if (lease) await playbackGuard.release(lease)
  }
}