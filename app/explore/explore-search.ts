export interface ExploreItem {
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

export interface ExploreDraft {
  q: string
  year: string
  date: string
}

export interface ExploreFilters {
  q: string | null
  year: string | null
  date: string | null
}

export interface ExploreSearchPayload {
  items: ExploreItem[]
  nextPage: number | null
  page: number
  pageSize: number
  total: number
}

export function normalizeExploreFilters(draft: ExploreDraft): {
  filters: ExploreFilters | null
  error: string | null
  errorField: 'q' | 'year' | 'date' | null
} {
  const q = draft.q.trim()
  const year = draft.year.trim()
  const date = draft.date.trim()

  if (q.length > 120) return { filters: null, error: 'Search text must be 120 characters or fewer', errorField: 'q' }
  if (year && (!/^\d{4}$/.test(year) || Number(year) < 1965 || Number(year) > 1995)) {
    return { filters: null, error: 'Year must be from 1965 to 1995', errorField: 'year' }
  }
  if (date && !isValidExploreDate(date)) {
    return { filters: null, error: 'Enter a valid exact date', errorField: 'date' }
  }
  if (year && date && date.slice(0, 4) !== year) {
    return { filters: null, error: 'Exact date must fall within the selected year', errorField: 'date' }
  }

  return {
    filters: { q: q || null, year: year || null, date: date || null },
    error: null,
    errorField: null
  }
}

export function buildExploreSearchUrl(filters: ExploreFilters, page: number): string {
  const params = new URLSearchParams()
  if (filters.q) params.set('q', filters.q)
  if (filters.year) params.set('year', filters.year)
  if (filters.date) params.set('date', filters.date)
  params.set('page', String(page))
  return `/api/search?${params.toString()}`
}

export function appendUniqueRecordings(existing: ExploreItem[], incoming: ExploreItem[]): ExploreItem[] {
  const identifiers = new Set(existing.map(item => item.identifier))
  const uniqueIncoming = incoming.filter(item => {
    if (identifiers.has(item.identifier)) return false
    identifiers.add(item.identifier)
    return true
  })
  return uniqueIncoming.length > 0 ? [...existing, ...uniqueIncoming] : existing
}

export function getExploreItemTitle(item: ExploreItem): string {
  return item.title?.trim() || item.identifier
}

export function getExploreRecordingHref(item: ExploreItem): string {
  const date = item.date?.match(/^(\d{4}-\d{2}-\d{2})(?:T.*)?$/)?.[1]
  const canonicalDate = date && isValidExploreDate(date) ? date : null
  const year = canonicalDate?.slice(0, 4) ?? (item.year && /^\d{4}$/.test(item.year) ? item.year : 'unknown')
  return `/shows/${encodeURIComponent(year)}/${encodeURIComponent(canonicalDate ?? 'unknown')}/${encodeURIComponent(item.identifier)}`
}

export function getSafeSearchError(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.error)) return null
  const code = value.error.code
  const message = value.error.message
  if (typeof code !== 'string' || !/^[a-z0-9_]+$/.test(code)) return null
  if (typeof message !== 'string' || !message.trim() || message.length > 200) return null
  return message.trim()
}

export function isExploreSearchPayload(value: unknown, requestedPage: number): value is ExploreSearchPayload {
  if (!isRecord(value) || !Array.isArray(value.items)) return false
  if (value.page !== requestedPage || !Number.isSafeInteger(value.pageSize) || Number(value.pageSize) < 1) return false
  if (!Number.isSafeInteger(value.total) || Number(value.total) < 0) return false
  if (value.nextPage !== null && (!Number.isSafeInteger(value.nextPage) || Number(value.nextPage) !== requestedPage + 1 || Number(value.nextPage) > 1000)) return false
  return value.items.every(isExploreItem)
}

function isExploreItem(value: unknown): value is ExploreItem {
  if (!isRecord(value) || typeof value.identifier !== 'string' || !value.identifier.trim()) return false
  const nullableFields = ['title', 'year', 'date', 'venue', 'artist', 'location', 'source'] as const
  if (!nullableFields.every(field => value[field] === null || typeof value[field] === 'string')) return false
  return Array.isArray(value.collectionInfo) && value.collectionInfo.every(entry => typeof entry === 'string')
}

function isValidExploreDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function exploreModeFromParameter(mode: string | null): 'concerts' | 'songs' {
  return mode === 'songs' ? 'songs' : 'concerts'
}

export type ExploreSourceType = 'Soundboard' | 'Audience' | 'Matrix' | 'FM' | 'Unknown'

export interface ExploreConcertGroup {
  key: string
  date: string | null
  venue: string | null
  location: string | null
  evidence: string
  displayVenue: string | null
  displayLocation: string | null
  recordings: ExploreItem[]
}

export function normalizeConcertVenue(value: string | null): string {
  if (!value) return ''
  return value.normalize('NFKC').toLowerCase()
    .replace(/\btheatre\b/g, 'theater')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().replace(/\s+/g, ' ')
}

export function normalizeConcertLocation(value: string | null): string {
  if (!value) return ''
  return value.normalize('NFKC').toLowerCase()
    .replace(/\bcalifornia\b/g, 'ca')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().replace(/\s+/g, ' ')
}

export function getConcertPerformanceEvidence(item: ExploreItem): string {
  const title = item.title ?? ''
  const match = title.match(/\b(early|late|matinee|evening|afternoon|morning|first|second)\s+(?:show|performance)?\b/i)
  if (match) return match[1].toLowerCase()
  if (/\bset\s*(?:1|one|i)\b/i.test(title)) return 'set-1'
  if (/\bset\s*(?:2|two|ii)\b/i.test(title)) return 'set-2'
  return ''
}

export function groupConcertRecordings(items: ExploreItem[]): ExploreConcertGroup[] {
  const unique = appendUniqueRecordings([], items)
  const groups = new Map<string, ExploreConcertGroup>()

  for (const item of unique) {
    const display = splitConcertVenueLocation(item)
    const date = canonicalConcertDate(item.date)
    const venue = normalizeConcertVenue(display.venue)
    const location = normalizeConcertLocation(display.location)
    const evidence = getConcertPerformanceEvidence(item)

    if (!date) {
      const key = JSON.stringify(['undated', item.identifier])
      groups.set(key, { key, date: null, venue: item.venue, location: item.location, evidence, displayVenue: display.venue, displayLocation: display.location, recordings: [item] })
      continue
    }

    if (!venue) {
      const key = JSON.stringify([date, location, evidence])
      groups.set(key, { key, date, venue: item.venue, location: item.location, evidence, displayVenue: display.venue, displayLocation: display.location, recordings: [item] })
      continue
    }

    const key = JSON.stringify([date, venue, location, evidence])
    const existing = groups.get(key)
    if (existing) existing.recordings.push(item)
    else groups.set(key, { key, date, venue: item.venue, location: item.location, evidence, displayVenue: display.venue, displayLocation: display.location, recordings: [item] })
  }

  return [...groups.values()].sort((left, right) => {
    const dateSort = (left.date ?? '9999').localeCompare(right.date ?? '9999')
    if (dateSort !== 0) return dateSort
    return (left.venue ?? '').localeCompare(right.venue ?? '')
  })
}

export function classifyExploreSource(item: ExploreItem): ExploreSourceType {
  const source = `${item.source ?? ''} ${item.title ?? ''}`
  const identifier = item.identifier

  if (/\b(?:pre[- ]?fm|fm|broadcast)\b/i.test(source) && !/\b(?:matrix|mtx)\b/i.test(source)) return 'FM'
  if (/\b(?:matrix|mtx)\b/i.test(`${source} ${identifier}`) && !/\b(?:audience|aud|sbd|soundboard|composite|mix)\b/i.test(source)) return 'Matrix'
  if (/\b(?:sbd|soundboard)\b/i.test(`${source} ${identifier}`)) return 'Soundboard'
  if (/\b(?:aud|audience)\b/i.test(`${source} ${identifier}`)) return 'Audience'
  return 'Unknown'
}

export function formatExploreConcertDate(value: string | null): string | null {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/)
  if (!match) return null
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`)
  if (!Number.isFinite(date.getTime())) return null
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date)
}

export function formatExploreConcertTitle(item: ExploreItem): string {
  const title = item.title?.trim() || item.identifier
  if (!item.date && !item.venue) return title
  return title.replace(/^Grateful\s+Dead\s+(?:Live\s+)?(?:at\s+)?/i, '').replace(/\s+(?:on|@)\s+\d{4}-\d{2}-\d{2}.*$/i, '') || item.venue || item.identifier
}

export function splitConcertVenueLocation(item: ExploreItem): { venue: string | null; location: string | null } {
  if (!item.venue) return { venue: null, location: item.location }
  const parts = item.venue.split(',').map(part => part.trim()).filter(Boolean)
  if (parts.length >= 2 && /\b(venue|theater|theatre|hall|auditorium|arena|stadium|garden|center|centre|park)\b/i.test(parts[0])) {
    const displayVenue = parts[0].replace(/\bTheater\b/gi, 'Theatre')
    return { venue: displayVenue, location: item.location ?? parts.slice(1).join(', ') }
  }
  const displayVenue = item.venue.replace(/\bTheater\b/gi, 'Theatre')
  return { venue: displayVenue, location: item.location }
}

export function canonicalConcertDate(value: string | null): string | null {
  const match = value?.match(/^(\d{4}-\d{2}-\d{2})(?:T.*)?$/)
  if (!match || !isValidExploreDate(match[1])) return null
  return match[1]
}