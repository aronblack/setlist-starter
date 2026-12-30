import { Redis } from '@upstash/redis'

type CacheOptions = { ex: number }

type CacheClient = {
  get<T>(key: string): Promise<T | null>
  set(key: string, value: unknown, options: CacheOptions): Promise<unknown>
}

type RedisEnvironment = Readonly<Record<string, string | undefined>>

export function resolveRedisConfig(env: RedisEnvironment) {
  // Preserve the existing Vercel variable names; never combine credentials
  // from two different configurations.
  const pairs = [
    [env.KV_REST_API_URL, env.KV_REST_API_TOKEN],
    [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN]
  ]

  for (const [rawUrl, rawToken] of pairs) {
    const url = rawUrl?.trim()
    const token = rawToken?.trim()
    if (!url || !token) continue

    try {
      if (new URL(url).protocol === 'https:') return { url, token }
    } catch {
      // Invalid configuration disables this candidate.
    }
  }

  return null
}

async function withTimeout<T>(operation: () => Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Cache request timed out')), timeoutMs)
      })
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

// This cache is an optimization, not a source of truth. No Redis configuration,
// failed connections, request failures and slow Redis responses are cache misses.
export function createOptionalCache(
  getClient: () => CacheClient | null,
  { timeoutMs = 1000, retryAfterMs = 30_000 } = {}
) {
  let unavailableUntil = 0

  async function safely<T>(operation: (client: CacheClient) => Promise<T>): Promise<T | null> {
    if (Date.now() < unavailableUntil) return null

    try {
      const client = getClient()
      if (!client) return null
      return await withTimeout(() => operation(client), timeoutMs)
    } catch {
      // Skip Redis briefly after an error so repeated requests fall back quickly.
      unavailableUntil = Date.now() + retryAfterMs
      return null
    }
  }

  return {
    get<T = unknown>(key: string): Promise<T | null> {
      return safely(client => client.get<T>(key))
    },
    set(key: string, value: unknown, options: CacheOptions): Promise<unknown> {
      return safely(client => client.set(key, value, options))
    }
  }
}

let client: CacheClient | undefined
let redisClient: Redis | undefined

function getRedis(): Redis | null {
  if (redisClient) return redisClient
  const config = resolveRedisConfig(process.env)
  if (!config) return null
  redisClient = new Redis(config)
  return redisClient
}

function getRedisClient(): CacheClient | null {
  if (client) return client
  const redis = getRedis()
  if (!redis) return null
  client = {
    get: <T>(key: string) => redis.get<T>(key),
    set: (key, value, options) => redis.set(key, value, options)
  }
  return client
}

const kv = createOptionalCache(getRedisClient)

const acquirePlaybackScript = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], 60000) end
if count > 600 then return 0 end
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now)
if redis.call('ZCARD', KEYS[2]) >= 16 then return 0 end
redis.call('ZADD', KEYS[2], now + 45000, ARGV[1])
redis.call('PEXPIRE', KEYS[2], 45000)
return 1
`

type PlaybackGuardClient = {
  eval: (script: string, keys: string[], args: string[]) => Promise<unknown>
}

export function createPlaybackGuard(getClient: () => PlaybackGuardClient | null) {
  const keys = ['playback:guard:v1:rate', 'playback:guard:v1:leases']
  return {
    async acquire(lease: string): Promise<'allowed' | 'limited' | 'unavailable'> {
      try {
        const backend = getClient()
        if (!backend) return 'unavailable'
        const result = await withTimeout(() => backend.eval(acquirePlaybackScript, keys, [lease]), 1000)
        return result === 1 ? 'allowed' : result === 0 ? 'limited' : 'unavailable'
      } catch {
        return 'unavailable'
      }
    },
    async release(lease: string): Promise<void> {
      try {
        const backend = getClient()
        if (backend) await withTimeout(() => backend.eval("return redis.call('ZREM', KEYS[1], ARGV[1])", [keys[1]], [lease]), 1000)
      } catch {}
    }
  }
}

export const playbackGuard = createPlaybackGuard(() => {
  const redis = getRedis()
  return redis ? { eval: (script, keys, args) => redis.eval(script, keys, args) } : null
})

export default kv
