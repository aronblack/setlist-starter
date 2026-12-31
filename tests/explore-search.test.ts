import { describe, expect, it } from 'vitest'
import {
  appendUniqueRecordings,
  buildExploreSearchUrl,
  exploreModeFromParameter,
  getExploreItemTitle,
  getExploreRecordingHref,
  getSafeSearchError,
  isExploreSearchPayload,
  normalizeExploreFilters,
  type ExploreDraft,
  type ExploreItem
} from '../app/explore/explore-search'

function recording(identifier: string, title: string | null = identifier): ExploreItem {
  return {
    identifier,
    title,
    year: null,
    date: null,
    venue: null,
    artist: null,
    location: null,
    source: null,
    collectionInfo: []
  }
}

const emptyDraft: ExploreDraft = { q: '', year: '', date: '' }

describe('Explore search helpers', () => {
  it('opens the requested discovery mode from the URL parameter', () => {
    expect(exploreModeFromParameter('songs')).toBe('songs')
    expect(exploreModeFromParameter('concerts')).toBe('concerts')
    expect(exploreModeFromParameter(null)).toBe('concerts')
    expect(exploreModeFromParameter('unknown')).toBe('concerts')
  })

  it('normalizes query and filters while allowing browse and date-only searches', () => {
    expect(normalizeExploreFilters(emptyDraft)).toEqual({
      filters: { q: null, year: null, date: null },
      error: null,
      errorField: null
    })
    expect(normalizeExploreFilters({ q: '  Cornell  ', year: '1977', date: '' })).toEqual({
      filters: { q: 'Cornell', year: '1977', date: null },
      error: null,
      errorField: null
    })
    expect(normalizeExploreFilters({ ...emptyDraft, date: '1977-05-08' })).toEqual({
      filters: { q: null, year: null, date: '1977-05-08' },
      error: null,
      errorField: null
    })
    expect(normalizeExploreFilters({ ...emptyDraft, date: '1964-12-31' }).filters?.date).toBe('1964-12-31')
    expect(normalizeExploreFilters({ ...emptyDraft, date: '1996-01-01' }).filters?.date).toBe('1996-01-01')
    expect(normalizeExploreFilters({ ...emptyDraft, date: '2000-02-29' }).filters?.date).toBe('2000-02-29')
  })

  it('limits year filters and rejects impossible dates and contradictory year/date filters', () => {
    expect(normalizeExploreFilters({ ...emptyDraft, year: '1996' })).toMatchObject({
      error: 'Year must be from 1965 to 1995',
      errorField: 'year'
    })
    expect(normalizeExploreFilters({ ...emptyDraft, year: '1964' })).toMatchObject({
      error: 'Year must be from 1965 to 1995',
      errorField: 'year'
    })
    expect(normalizeExploreFilters({ ...emptyDraft, date: '1977-02-29' })).toMatchObject({
      error: 'Enter a valid exact date',
      errorField: 'date'
    })
    expect(normalizeExploreFilters({ ...emptyDraft, date: '1996-02-30' })).toMatchObject({
      error: 'Enter a valid exact date',
      errorField: 'date'
    })
    expect(normalizeExploreFilters({ ...emptyDraft, year: '1977', date: '1978-05-08' })).toMatchObject({
      error: 'Exact date must fall within the selected year',
      errorField: 'date'
    })
    expect(normalizeExploreFilters({ ...emptyDraft, q: 'x'.repeat(121) })).toMatchObject({
      error: 'Search text must be 120 characters or fewer',
      errorField: 'q'
    })
  })

  it('builds search URLs from normalized filters and includes a one-based page', () => {
    expect(buildExploreSearchUrl({ q: 'Cornell', year: '1977', date: '1977-05-08' }, 1))
      .toBe('/api/search?q=Cornell&year=1977&date=1977-05-08&page=1')
    expect(buildExploreSearchUrl({ q: null, year: null, date: null }, 2)).toBe('/api/search?page=2')
  })

  it('deduplicates incoming recordings by identifier without changing order', () => {
    const existing = [recording('first'), recording('second')]
    const merged = appendUniqueRecordings(existing, [recording('second', 'duplicate'), recording('third'), recording('third', 'duplicate')])

    expect(merged.map(item => item.identifier)).toEqual(['first', 'second', 'third'])
    expect(merged[1].title).toBe('second')
    expect(appendUniqueRecordings(existing, [recording('first')])).toBe(existing)
  })

  it('falls back to the recording identifier when title metadata is missing', () => {
    expect(getExploreItemTitle(recording('archive-id', null))).toBe('archive-id')
  })

  it('uses the canonical calendar date and matching year for recording links', () => {
    expect(getExploreRecordingHref({ ...recording('archive-id'), date: '1977-05-08T00:00:00Z', year: '1978' }))
      .toBe('/shows/1977/1977-05-08/archive-id')
    expect(getExploreRecordingHref({ ...recording('archive-id'), date: '1977-05-08' }))
      .toBe('/shows/1977/1977-05-08/archive-id')
    expect(getExploreRecordingHref({ ...recording('archive-id'), date: '1977-02-29', year: '1977' }))
      .toBe('/shows/1977/unknown/archive-id')
  })

  it('uses only bounded, schema-valid API error messages', () => {
    expect(getSafeSearchError({ error: { code: 'archive_unavailable', message: 'Unavailable' } })).toBe('Unavailable')
    expect(getSafeSearchError({ error: { code: 'invalid code', message: 'Bad request' } })).toBeNull()
    expect(getSafeSearchError({ error: { code: 'failure', message: 'x'.repeat(201) } })).toBeNull()
    expect(getSafeSearchError({ message: 'Bad request' })).toBeNull()
  })

  it('accepts a valid API payload and rejects wrong pages or invalid item schemas', () => {
    const payload = {
      items: [recording('archive-id')],
      nextPage: 2,
      page: 1,
      pageSize: 20,
      total: 21
    }

    expect(isExploreSearchPayload(payload, 1)).toBe(true)
    expect(isExploreSearchPayload(payload, 2)).toBe(false)
    expect(isExploreSearchPayload({ ...payload, items: [{ identifier: 'archive-id' }] }, 1)).toBe(false)
  })
})