import { parseConsultationIdentity } from '@/lib/archive/playback-consultation'

export const runtime = 'nodejs'

const maxBodyBytes = 1024
const bodyTimeoutMs = 3000
const maxRequestsPerMinute = 20
let windowStart = 0
let requestsInWindow = 0

function response(status: number) {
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
  const now = Date.now()
  if (now < windowStart || now - windowStart >= 60_000) {
    windowStart = now
    requestsInWindow = 0
  }
  if (requestsInWindow >= maxRequestsPerMinute) return response(429)
  requestsInWindow += 1

  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  const encoding = request.headers.get('content-encoding')
  const length = request.headers.get('content-length')
  if (contentType !== 'application/json' || (encoding && encoding.toLowerCase() !== 'identity') ||
    (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBodyBytes))) return response(400)

  let identity
  try {
    identity = parseConsultationIdentity(await readBody(request))
  } catch {
    return response(400)
  }
  if (!identity || request.signal.aborted) return response(400)

  return response(200)
}