import { NextRequest, NextResponse } from 'next/server'
import kv from '@/lib/kv'
import { ArchiveInputError, ArchiveResponseTooLargeError, ArchiveUpstreamError } from '@/lib/archive/errors'
import { createArchiveClient, validateArchiveIdentifier } from '@/lib/archive/client'
import type { ArchiveSearchDocument, ArchiveSearchResponse } from '@/lib/archive/types'

export const runtime = 'nodejs'
export const revalidate = 0
export const dynamic = 'force-dynamic'

const PAGE_SIZE = 50
const SEARCH_CACHE_TTL_SECONDS = 60 * 60 * 24
const SEARCH_CACHE_VERSION = 'v6'

interface SearchItem {
  identifier: string
  title: string | null
  year: string | null
  date: string | null
  venue: string | null
  artist: string | null
  location: string | null
  source: string | null
  collectionInfo: string[]
}

interface SearchPayload {
  items: SearchItem[]
  nextPage: number | null
  page: number
  pageSize: number
  total: number
}

function normalizedString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim()
  return normalized || null
}

function normalizedYear(value: unknown): string | null {
  const year = normalizedString(value)
  return year && /^\d{4}$/.test(year) && Number(year) >= 1965 && Number(year) <= 1995 ? year : null
}

function projectDocument(document: ArchiveSearchDocument): SearchItem {
  if (typeof document.identifier !== 'string') {
    throw new ArchiveUpstreamError('invalid_response', 'Archive search result has no valid identifier')
  }

  let identifier: string
  try {
    identifier = validateArchiveIdentifier(document.identifier)
  } catch {
    throw new ArchiveUpstreamError('invalid_response', 'Archive search result has an invalid identifier')
  }

  const collectionValue = document.collection
  const collectionInfo = (Array.isArray(collectionValue) ? collectionValue : [collectionValue])
    .map(normalizedString)
    .filter((value): value is string => value !== null)

  const title = normalizedString(document.title)
  const recordingDate = canonicalSearchDate(document.date)
  const explicitYear = normalizedYear(document.year)
  const explicitLocation = normalizedString(document.location)
  const coverage = normalizedString(document.coverage)
  const extracted = extractVenueAndDate(title)

  let venue: string | null = null
  let location: string | null = explicitLocation

  if (coverage && looksGeographicLocation(coverage) && !location) {
    location = coverage
  } else if (coverage) {
    venue = coverage
  }

  if (extracted.venue && extracted.date && (!recordingDate || extracted.date === recordingDate)) {
    if (looksGeographicLocation(coverage) || !coverage) {
      venue = displayVenueName(extracted.venue)
    }
  }

  if (venue) venue = displayVenueName(venue)
  const date = recordingDate ?? (extracted.date && extracted.venue ? extracted.date : null)

  return {
    identifier,
    title,
    year: explicitYear ?? (date ? date.slice(0, 4) : null),
    date,
    venue,
    artist: normalizedString(document.creator),
    location,
    source: normalizedString(document.source),
    collectionInfo
  }
}

function isValidCachedPayload(value: unknown, page: number): value is SearchPayload {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const payload = value as Record<string, unknown>
  if (
    payload.page !== page || payload.pageSize !== PAGE_SIZE ||
    !Number.isSafeInteger(payload.total) || (payload.total as number) < 0 ||
    !Array.isArray(payload.items) ||
    (payload.nextPage !== null && payload.nextPage !== page + 1)
  ) return false

  return payload.items.every(valueItem => {
    if (typeof valueItem !== 'object' || valueItem === null || Array.isArray(valueItem)) return false
    const item = valueItem as Record<string, unknown>
    try {
      if (typeof item.identifier !== 'string') return false
      validateArchiveIdentifier(item.identifier)
    } catch {
      return false
    }
    return ['title', 'year', 'date', 'venue', 'artist', 'location', 'source'].every(field =>
      item[field] === null || typeof item[field] === 'string'
    ) && Array.isArray(item.collectionInfo) && item.collectionInfo.every(entry => typeof entry === 'string')
  })
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status, headers: { 'Cache-Control': 'no-store' } })
}

function cacheKey(query: string | null, year: string | null, date: string | null, page: number) {
  const normalizedParams = JSON.stringify([query, year, date, page, PAGE_SIZE])
  return `archive:search:${SEARCH_CACHE_VERSION}:${encodeURIComponent(normalizedParams)}`
}

function sortPageDocuments(documents: ArchiveSearchDocument[]) {
  return [...documents].sort((left, right) => {
    const leftDate = normalizedString(left.date) ?? ''
    const rightDate = normalizedString(right.date) ?? ''
    if (leftDate !== rightDate) return leftDate < rightDate ? -1 : 1
    const leftIdentifier = normalizedString(left.identifier) ?? ''
    const rightIdentifier = normalizedString(right.identifier) ?? ''
    return leftIdentifier < rightIdentifier ? -1 : leftIdentifier > rightIdentifier ? 1 : 0
  })
}

function buildPayload(archiveResponse: ArchiveSearchResponse, page: number): SearchPayload {
  const items = sortPageDocuments(archiveResponse.response.docs).map(projectDocument)
  return {
    items,
    nextPage: page * PAGE_SIZE < archiveResponse.response.numFound ? page + 1 : null,
    page,
    pageSize: PAGE_SIZE,
    total: archiveResponse.response.numFound
  }
}

function canonicalSearchDate(value: unknown): string | null {
  const date = normalizedString(value)
  if (!date) return null
  const match = /^(\d{4}-\d{2}-\d{2})(?:T.*)?$/.exec(date)
  if (!match) return null
  const parsed = new Date(`${match[1]}T00:00:00Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== match[1]) return null
  return match[1]
}

function extractVenueAndDate(title: string | null): { venue: string | null; date: string | null } {
  if (!title) return { venue: null, date: null }
  const match = /^.*\bLive\s+at\s+(.+?)\s+on\s+(\d{4}-\d{2}-\d{2})(?:$|\s)/i.exec(title)
  if (!match) return { venue: null, date: null }
  const venue = match[1].trim().replace(/[,;\s]+$/, '')
  const date = canonicalSearchDate(match[2])
  return { venue: venue || null, date }
}

function looksGeographicLocation(value: string | null): boolean {
  if (!value) return false
  return /,\s*(?:[A-Z]{2}|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)(?:\s*,.*)?$/.test(value)
}

function displayVenueName(value: string | null): string | null {
  if (!value) return null
  return value.trim().replace(/\btheater\b/gi, 'Theatre').replace(/\btheatre\b/gi, 'Theatre').replace(/\s+/g, ' ') || null
}

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams
    const query = (searchParams.get('q') || searchParams.get('query') || searchParams.get('term') || '').trim() || null
    const rawYear = searchParams.get('year')?.trim() || null
    const rawDate = searchParams.get('date')?.trim() || null
    const rawPage = searchParams.get('page') ?? '1'
    const page = Number(rawPage)

    if (query && query.length > 120) {
      return errorResponse(400, 'invalid_query', 'Search text must be 120 characters or fewer')
    }
    if (rawYear && (!/^\d{4}$/.test(rawYear) || Number(rawYear) < 1965 || Number(rawYear) > 1995)) {
      return errorResponse(400, 'invalid_year', 'Year must be a four-digit year from 1965 to 1995')
    }
    if (rawDate && !validDate(rawDate)) {
      return errorResponse(400, 'invalid_date', 'Date must be a valid YYYY-MM-DD date')
    }
    if (rawDate && rawYear && rawDate.slice(0, 4) !== rawYear) {
      return errorResponse(400, 'invalid_date', 'Date must fall within the selected year')
    }
    if (!/^[1-9]\d*$/.test(rawPage) || !Number.isSafeInteger(page) || page > 1000) {
      return errorResponse(400, 'invalid_page', 'Page must be an integer from 1 to 1000')
    }

    const noCache = searchParams.has('nocache')
    const key = cacheKey(query, rawYear, rawDate, page)
    if (!noCache) {
      try {
        const cached: unknown = await kv.get(key)
        if (isValidCachedPayload(cached, page)) {
          return NextResponse.json(cached, { headers: { 'Cache-Control': 'no-store' } })
        }
      } catch {}
    }

    const archiveResponse = await createArchiveClient().search({
      ...(query ? { query } : {}),
      ...(rawYear ? { year: rawYear } : {}),
      ...(rawDate ? { date: rawDate } : {}),
      page,
      rows: PAGE_SIZE
    }, req.signal)
    const payload = buildPayload(archiveResponse, page)

    if (!noCache) {
      try {
        await kv.set(key, payload, { ex: SEARCH_CACHE_TTL_SECONDS })
      } catch {}
    }

    return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof ArchiveInputError) {
      return errorResponse(400, 'invalid_search', error.message)
    }
    if (error instanceof ArchiveUpstreamError) {
      if (error.code === 'timeout') {
        return errorResponse(504, 'archive_timeout', 'The Archive request timed out')
      }
      if (error.code === 'network' || error.code === 'rate_limited' ||
        (error.code === 'upstream_http' && (error.status ?? 0) >= 500)) {
        return errorResponse(503, 'archive_unavailable', 'The Archive service is temporarily unavailable')
      }
      return errorResponse(502, 'invalid_archive_response', 'The Archive returned an invalid response')
    }
    if (error instanceof ArchiveResponseTooLargeError) {
      return errorResponse(502, 'invalid_archive_response', 'The Archive returned an invalid response')
    }
    return errorResponse(500, 'internal_error', 'Unable to process this request')
  }
}
