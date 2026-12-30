import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOptionalCache, createPlaybackGuard, resolveRedisConfig } from '../lib/kv'

afterEach(() => vi.useRealTimers())

describe('Redis configuration', () => {
  it('supports existing KV credentials without requiring a new configuration', () => {
    expect(resolveRedisConfig({
      KV_REST_API_URL: 'https://legacy.example',
      KV_REST_API_TOKEN: 'legacy-token',
      UPSTASH_REDIS_REST_URL: 'https://new.example',
      UPSTASH_REDIS_REST_TOKEN: 'new-token'
    })).toEqual({ url: 'https://legacy.example', token: 'legacy-token' })
  })

  it('supports complete Upstash credentials independently of legacy values', () => {
    expect(resolveRedisConfig({
      KV_REST_API_TOKEN: 'legacy-token',
      UPSTASH_REDIS_REST_URL: 'https://new.example',
      UPSTASH_REDIS_REST_TOKEN: 'new-token'
    })).toEqual({ url: 'https://new.example', token: 'new-token' })
  })

  it('does not mix partial credentials or accept malformed or insecure URLs', () => {
    expect(resolveRedisConfig({
      KV_REST_API_URL: 'https://legacy.example',
      UPSTASH_REDIS_REST_TOKEN: 'other-token'
    })).toBeNull()
    expect(resolveRedisConfig({ KV_REST_API_URL: 'http://redis.example', KV_REST_API_TOKEN: 'token' })).toBeNull()
    expect(resolveRedisConfig({ KV_REST_API_URL: 'not a URL', KV_REST_API_TOKEN: 'token' })).toBeNull()
  })
})

describe('optional cache', () => {
  it('returns misses for reads and skips writes when unconfigured', async () => {
    const cache = createOptionalCache(() => null)
    await expect(cache.get('key')).resolves.toBeNull()
    await expect(cache.set('key', { title: 'Show' }, { ex: 60 })).resolves.toBeNull()
  })

  it('preserves cached values, keys and expiration', async () => {
    const get = vi.fn<(key: string) => Promise<{ title: string }>>(async () => ({ title: 'Show' }))
    const set = vi.fn<(key: string, value: unknown, options: { ex: number }) => Promise<string>>(async () => 'OK')
    const cache = createOptionalCache(() => ({ get: <T>(key: string) => get(key) as Promise<T | null>, set }))
    await expect(cache.get<{ title: string }>('show')).resolves.toEqual({ title: 'Show' })
    await expect(cache.set('show', { title: 'Show' }, { ex: 60 })).resolves.toBe('OK')
    expect(get).toHaveBeenCalledWith('show')
    expect(set).toHaveBeenCalledWith('show', { title: 'Show' }, { ex: 60 })
  })

  it('does not propagate initialization failures', async () => {
    const cache = createOptionalCache(() => { throw new Error('initialization failed') })
    await expect(cache.get('key')).resolves.toBeNull()
  })

  it('does not propagate failed reads or writes and recovers after a cooldown', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const get = vi.fn<(key: string) => Promise<never>>(async () => { throw new Error('read failed') })
    const set = vi.fn(async () => { throw new Error('write failed') })
    const cache = createOptionalCache(() => ({ get, set }), { retryAfterMs: 500 })
    await expect(cache.get('key')).resolves.toBeNull()
    await expect(cache.set('key', 1, { ex: 60 })).resolves.toBeNull()
    expect(set).not.toHaveBeenCalled()

    vi.setSystemTime(new Date('2026-01-01T00:00:01Z'))
    await expect(cache.set('key', 1, { ex: 60 })).resolves.toBeNull()
    expect(set).toHaveBeenCalledOnce()
  })

  it('bounds a slow response and resumes cache requests after the cooldown', async () => {
    vi.useFakeTimers()
    const get = vi.fn<(key: string) => Promise<never>>(() => new Promise(() => {}))
    const set = vi.fn(async () => 'OK')
    const cache = createOptionalCache(() => ({ get, set }), { timeoutMs: 100, retryAfterMs: 200 })

    const pending = cache.get('key')
    await vi.advanceTimersByTimeAsync(100)
    await expect(pending).resolves.toBeNull()
    await expect(cache.get('key')).resolves.toBeNull()
    expect(get).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(200)
    await expect(cache.set('key', 1, { ex: 60 })).resolves.toBe('OK')
  })
})

describe('distributed playback guard', () => {
  it('fails closed without a backend, on errors, and for unexpected results', async () => {
    await expect(createPlaybackGuard(() => null).acquire('lease')).resolves.toBe('unavailable')
    await expect(createPlaybackGuard(() => ({ eval: async () => { throw new Error('backend failure') } })).acquire('lease')).resolves.toBe('unavailable')
    await expect(createPlaybackGuard(() => ({ eval: async () => 'unexpected' })).acquire('lease')).resolves.toBe('unavailable')
  })

  it('distinguishes a limited request and releases acquired leases', async () => {
    const evaluate = vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(1).mockResolvedValueOnce(1)
    const guard = createPlaybackGuard(() => ({ eval: evaluate }))
    await expect(guard.acquire('first')).resolves.toBe('limited')
    await expect(guard.acquire('second')).resolves.toBe('allowed')
    await guard.release('second')
    expect(evaluate).toHaveBeenLastCalledWith(expect.stringContaining('ZREM'), ['playback:guard:v1:leases'], ['second'])
  })

  it('fails closed when the backend stalls', async () => {
    vi.useFakeTimers()
    const guard = createPlaybackGuard(() => ({ eval: () => new Promise(() => {}) }))
    const result = guard.acquire('lease')
    await vi.advanceTimersByTimeAsync(1000)
    await expect(result).resolves.toBe('unavailable')
  })
})
