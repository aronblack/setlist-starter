import 'server-only'
import kv from '@/lib/kv'
import { createArchiveClient, validateArchiveIdentifier } from './client'
import { getArchiveItem } from './item-service'
import type { ArchiveItemData } from './item-service'

export type SongSource = 'all' | 'audience' | 'soundboard' | 'matrix'
export interface SongSearchParams {
  query: string
  yearFrom: string | null
  yearTo: string | null
  source: SongSource
  page: number
}

const candidateCount = 8
const candidateWindow = 40
const cacheLifetime = 60
const recentItems = new Map<string, { expires: number; item: ArchiveItemData }>()

function safeText(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.length <= 1000 && !/https?:\/\//i.test(value))
}

function cachedItem(value: unknown, identifier: string): value is ArchiveItemData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value as ArchiveItemData
  if (!item.recording || item.recording.identifier !== identifier || !Array.isArray(item.tracks) || item.tracks.length > 500) return false
  if (!['stream_only', 'no_compatible_audio', 'unverified'].includes(item.availability)) return false
  if (item.recording.itemUrl !== `https://archive.org/details/${encodeURIComponent(identifier)}`) return false
  if (![item.recording.title ?? null, item.recording.date ?? null, item.recording.venue ?? null, item.recording.location ?? null, item.recording.source ?? null].every(safeText)) return false
  return item.tracks.every(track => !!track && typeof track === 'object' &&
    (track.id === undefined || /^archive-sha256:[a-f0-9]{64}$/.test(track.id)) && safeText(track.title) &&
    (track.durationSeconds === null || (typeof track.durationSeconds === 'number' && Number.isFinite(track.durationSeconds) && track.durationSeconds >= 0 && track.durationSeconds <= 86400)) &&
    (track.discNumber === null || Number.isSafeInteger(track.discNumber)) &&
    (track.trackNumber === null || Number.isSafeInteger(track.trackNumber)) && Number.isSafeInteger(track.order))
}

function publicProjection(item: ArchiveItemData): ArchiveItemData {
  return {
    recording: {
      identifier: item.recording.identifier,
      itemUrl: item.recording.itemUrl,
      title: item.recording.title ?? null,
      date: item.recording.date ?? null,
      venue: item.recording.venue ?? null,
      location: item.recording.location ?? null,
      source: item.recording.source ?? null
    },
    availability: item.availability,
    tracks: item.tracks.map(track => ({
      ...(track.id ? { id: track.id } : {}),
      title: track.title,
      discNumber: track.discNumber,
      trackNumber: track.trackNumber,
      durationSeconds: track.durationSeconds,
      order: track.order
    }))
  }
}

function normalizedTitle(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/^gd\d{2,4}-\d{2}-\d{2}\s+t\d{1,3}\s+/i, '')
    .replace(/^(?:track\s*)?\d{1,3}\s*[-.]\s+/, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
}

export function matchesSongTitle(title: string, query: string): boolean {
  const expected = normalizedTitle(query)
  if (!expected) return false
  return title.split(/\s*(?:->|→|>|\/|;|\|)\s*/).some(part => normalizedTitle(part) === expected)
}

export function recordingSourceType(value: string | null | undefined, identifier?: string): Exclude<SongSource, 'all'> | null {
  const identifierTokens = identifier?.split('.') ?? []
  const identified = new Set(identifierTokens.flatMap(token => {
    if (/^(?:matrix|mtx)$/i.test(token)) return ['matrix' as const]
    if (/^(?:soundboard|sbd)$/i.test(token)) return ['soundboard' as const]
    if (/^(?:audience|aud)$/i.test(token)) return ['audience' as const]
    return []
  }))
  if (identified.size > 1) return null
  const fromIdentifier = [...identified][0]
  const explicit = value?.trim().match(/^(?:source\s*:\s*)?(audience|soundboard|matrix|aud|sbd|mtx)(?:\b|\s*[:>-])/i)?.[1]?.toLowerCase()
  const explicitType = explicit === 'matrix' || explicit === 'mtx' ? 'matrix' : explicit === 'soundboard' || explicit === 'sbd' ? 'soundboard' : explicit === 'audience' || explicit === 'aud' ? 'audience' : null
  if (fromIdentifier && explicitType && fromIdentifier !== explicitType) return null
  if (fromIdentifier) return fromIdentifier
  if (!value) return null
  if (/\b(?:matrix|mtx)\b/i.test(value)) return 'matrix'
  const audience = /\b(?:audience|aud)\b/i.test(value)
  const soundboard = /\b(?:soundboard|sbd)\b/i.test(value)
  return audience === soundboard ? null : audience ? 'audience' : 'soundboard'
}

export function diversifyCandidates(documents: { identifier: string; date: unknown }[]): string[] {
  const groups = new Map<string, string[]>()
  const seen = new Set<string>()
  for (const document of documents) {
    if (seen.has(document.identifier)) continue
    seen.add(document.identifier)
    const date = typeof document.date === 'string' ? document.date.match(/^\d{4}-\d{2}-\d{2}(?:T|$)/)?.[0].slice(0, 10) : undefined
    const key = date ?? document.identifier
    const group = groups.get(key) ?? []
    group.push(document.identifier)
    groups.set(key, group)
  }
  const result: string[] = []
  for (let index = 0; result.length < seen.size; index += 1) {
    for (const group of groups.values()) if (group[index]) result.push(group[index])
  }
  return result
}

async function publicItem(identifier: string, signal: AbortSignal): Promise<ArchiveItemData | null> {
  const key = `archive:song-item:v1:${identifier}`
  if (signal.aborted) throw new Error('Search cancelled')
  const recent = recentItems.get(identifier)
  if (recent && recent.expires > Date.now()) return publicProjection(recent.item)
  recentItems.delete(identifier)
  const cached: unknown = await kv.get(key)
  if (signal.aborted) throw new Error('Search cancelled')
  const cachedEntry = cached && typeof cached === 'object' && !Array.isArray(cached)
    ? cached as { expires?: unknown; item?: unknown } : null
  if (cachedEntry && typeof cachedEntry.expires === 'number' && cachedEntry.expires > Date.now() &&
    cachedEntry.expires <= Date.now() + cacheLifetime * 1000 && cachedItem(cachedEntry.item, identifier)) {
    const projection = publicProjection(cachedEntry.item)
    if (recentItems.size >= 64) recentItems.delete(recentItems.keys().next().value!)
    recentItems.set(identifier, { expires: cachedEntry.expires, item: projection })
    return projection
  }
  const result = await getArchiveItem(identifier, { includeTrackIds: true, signal, requireMatchingIdentifier: true })
  if (signal.aborted) throw new Error('Search cancelled')
  if (!result.ok) {
    if (result.status === 404) return null
    throw new Error('Recording details could not be loaded')
  }
  const recording = {
    identifier: result.recording.identifier,
    itemUrl: result.recording.itemUrl,
    title: safeText(result.recording.title ?? null) ? result.recording.title ?? null : null,
    date: safeText(result.recording.date ?? null) ? result.recording.date ?? null : null,
    venue: safeText(result.recording.venue ?? null) ? result.recording.venue ?? null : null,
    location: safeText(result.recording.location ?? null) ? result.recording.location ?? null : null,
    source: safeText(result.recording.source ?? null) ? result.recording.source ?? null : null
  }
  const projection = { recording, tracks: result.tracks.filter(track => safeText(track.title)), availability: result.availability }
  if (!cachedItem(projection, identifier)) return null
  const safeProjection = publicProjection(projection)
  const expires = Date.now() + cacheLifetime * 1000
  await kv.set(key, { expires, item: safeProjection }, { ex: cacheLifetime })
  if (signal.aborted) throw new Error('Search cancelled')
  if (recentItems.size >= 64) recentItems.delete(recentItems.keys().next().value!)
  recentItems.set(identifier, { expires, item: safeProjection })
  return safeProjection
}

export async function searchSongPerformances(params: SongSearchParams, signal: AbortSignal) {
  const query = params.query.trim()
  if (!query || query.length > 120 || !normalizedTitle(query)) throw new Error('Enter a song title')
  if (!Number.isInteger(params.page) || params.page < 1 || params.page > 100) throw new Error('Invalid page')
  if (!['all', 'audience', 'soundboard', 'matrix'].includes(params.source)) throw new Error('Invalid source')
  if ((params.yearFrom && !/^\d{4}$/.test(params.yearFrom)) || (params.yearTo && !/^\d{4}$/.test(params.yearTo)) ||
    (params.yearFrom && (Number(params.yearFrom) < 1965 || Number(params.yearFrom) > 1995)) ||
    (params.yearTo && (!params.yearFrom || Number(params.yearTo) < Number(params.yearFrom) || Number(params.yearTo) > 1995))) throw new Error('Invalid year range')
  const windowPage = Math.ceil(params.page / (candidateWindow / candidateCount))
  const response = await createArchiveClient().search({
    query, includeDescription: true, page: windowPage, rows: candidateWindow,
    ...(params.yearFrom ? { year: params.yearFrom } : {}),
    ...(params.yearTo ? { yearEnd: params.yearTo } : {})
  }, signal)
  const documents = response.response.docs.flatMap(document => {
    try { return typeof document.identifier === 'string' ? [{ identifier: validateArchiveIdentifier(document.identifier), date: document.date }] : [] } catch { return [] }
  })
  const candidates = diversifyCandidates(documents)
  const offset = ((params.page - 1) % (candidateWindow / candidateCount)) * candidateCount
  const identifiers = candidates.slice(offset, offset + candidateCount)
  const items: ArchiveItemData[] = []
  for (let index = 0; index < identifiers.length; index += 2) {
    const batch = await Promise.all(identifiers.slice(index, index + 2).map(identifier => publicItem(identifier, signal)))
    items.push(...batch.filter((item): item is ArchiveItemData => item !== null))
  }
  const performances = items.flatMap(item => {
    if (params.yearFrom) {
      const date = item.recording.date?.match(/^(\d{4}-\d{2}-\d{2})(?:T.*)?$/)?.[1]
      const parsed = date ? new Date(`${date}T00:00:00Z`) : null
      const year = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date?.slice(0, 4) : null
      if (!year || Number(year) < Number(params.yearFrom) || Number(year) > Number(params.yearTo ?? params.yearFrom)) return []
    }
    const sourceType = recordingSourceType(item.recording.source, item.recording.identifier)
    if (params.source !== 'all' && sourceType !== params.source) return []
    return item.tracks.filter(track => track.id && track.title && matchesSongTitle(track.title, query))
      .map(track => ({ recording: item.recording, track, sourceType }))
  })
  return {
    performances,
    nextPage: params.page < 100 && (offset + candidateCount < candidates.length || windowPage * candidateWindow < response.response.numFound) ? params.page + 1 : null,
    candidatesChecked: identifiers.length,
    partial: true
  }
}