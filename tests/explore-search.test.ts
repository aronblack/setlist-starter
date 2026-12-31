import { describe, expect, it } from 'vitest'
import {
  appendUniqueRecordings,
  classifyExploreSource,
  groupConcertRecordings,
  normalizeConcertVenue,
  splitConcertVenueLocation,
  buildExploreSearchUrl,
  exploreModeFromParameter,
  getExploreItemTitle,
  getExploreRecordingHref,
  getSafeSearchError,
  isExploreSearchPayload,
  normalizeExploreFilters,
  type ExploreDraft,
  type ExploreItem,
  canonicalConcertDate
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

  it('classifies sources into known and unknown types', () => {
    expect(classifyExploreSource({ ...recording('x.sbd'), source: 'Soundboard' })).toBe('Soundboard')
    expect(classifyExploreSource({ ...recording('x.aud'), source: 'Audience' })).toBe('Audience')
    expect(classifyExploreSource({ ...recording('x.mtx'), source: 'Matrix' })).toBe('Matrix')
    expect(classifyExploreSource(recording('unknown-source'))).toBe('Unknown')
  })

  it('groups concert recordings by date and venue', () => {
    const recordings = [
      { ...recording('1'), date: '1977-05-08', venue: 'Venue A' },
      { ...recording('2'), date: '1977-05-08', venue: 'Venue A' },
      { ...recording('3'), date: '1977-05-09', venue: 'Venue B' },
      { ...recording('4'), date: '1977-05-09', venue: 'Venue B' }
    ]

    const grouped = groupConcertRecordings(recordings)

    expect(grouped).toHaveLength(2)
    expect(grouped[0].date).toBe('1977-05-08')
    expect(grouped[0].venue).toBe('Venue A')
    expect(grouped[0].recordings).toHaveLength(2)
    expect(grouped[1].date).toBe('1977-05-09')
    expect(grouped[1].venue).toBe('Venue B')
    expect(grouped[1].recordings).toHaveLength(2)
  })

  it('normalizes concert venue names', () => {
    expect(normalizeConcertVenue('Madison Square Garden')).toBe('madison square garden')
    expect(normalizeConcertVenue('madison square garden')).toBe('madison square garden')
    expect(normalizeConcertVenue('The Fillmore')).toBe('the fillmore')
    expect(normalizeConcertVenue('')).toBe('')
    expect(normalizeConcertVenue(null)).toBe('')
  })

  it('groups multiple Orpheum recordings and merges pagination without duplicate identifiers', () => {
    const first = { ...recording('orpheum-sbd'), date: '1976-07-12', venue: 'Orpheum Theatre', location: 'San Francisco, CA', source: 'Soundboard' }
    const alias = { ...recording('orpheum-aud'), date: '1976-07-12T00:00:00Z', venue: 'Orpheum Theater', location: 'San Francisco, California', source: 'Audience' }
    const duplicate = { ...recording('orpheum-sbd'), date: '1976-07-12', venue: 'Orpheum Theatre', location: 'San Francisco, CA', source: 'Soundboard duplicate' }

    const firstPage = appendUniqueRecordings([], [first, alias])
    const merged = appendUniqueRecordings(firstPage, [duplicate])
    const groups = groupConcertRecordings(merged)

    expect(canonicalConcertDate(first.date)).toBe('1976-07-12')
    expect(canonicalConcertDate(alias.date)).toBe('1976-07-12')
    expect(normalizeConcertVenue('Orpheum Theatre')).toBe(normalizeConcertVenue('Orpheum Theater'))
    expect(merged.map(item => item.identifier)).toEqual(['orpheum-sbd', 'orpheum-aud'])
    expect(groups).toHaveLength(1)
  })

  it('does not merge different concerts or known separate performances', () => {
    const early = { ...recording('early'), date: '1976-07-12', venue: 'Orpheum Theatre', location: 'San Francisco, CA', title: 'Early Show' }
    const late = { ...recording('late'), date: '1976-07-12', venue: 'Orpheum Theater', location: 'San Francisco, CA', title: 'Late Show' }
    const otherVenue = { ...recording('other'), date: '1976-07-12', venue: 'Winterland', location: 'San Francisco, CA', title: 'Grateful Dead Live' }

    const groups = groupConcertRecordings([early, late, otherVenue])
    expect(groups).toHaveLength(3)
  })

  it('classifies available source types and leaves unknown recordings unknown', () => {
    expect(classifyExploreSource({ ...recording('x.sbd'), source: 'Soundboard' })).toBe('Soundboard')
    expect(classifyExploreSource({ ...recording('x.aud'), source: 'Audience' })).toBe('Audience')
    expect(classifyExploreSource({ ...recording('x.mtx'), source: 'Matrix' })).toBe('Matrix')
    expect(classifyExploreSource({ ...recording('x.fm'), source: 'FM Broadcast' })).toBe('FM')
    expect(classifyExploreSource(recording('unknown-id'))).toBe('Unknown')
  })

  it('reports loaded concert and recording counts without changing canonical navigation', () => {
    const first = { ...recording('orpheum-sbd'), date: '1976-07-12', venue: 'Orpheum Theatre', location: 'San Francisco, CA' }
    const second = { ...recording('orpheum-aud'), date: '1976-07-12', venue: 'Orpheum Theatre', location: 'San Francisco, CA' }
    const groups = groupConcertRecordings([first, second])

    expect(groups).toHaveLength(1)
    expect(groups[0].recordings).toHaveLength(2)
    expect(getExploreRecordingHref(first)).toBe('/shows/1976/1976-07-12/orpheum-sbd')
  })

  it('preserves venue names after grouping and pagination', () => {
    const first = { ...recording('orpheum-sbd'), date: '1976-07-12', venue: 'Orpheum Theatre, San Francisco, California', location: null, source: 'Soundboard' }
    const second = { ...recording('orpheum-aud'), date: '1976-07-12', venue: 'Orpheum Theater', location: 'San Francisco, CA', source: 'Audience' }
    const merged = appendUniqueRecordings([first], [second])
    const groups = groupConcertRecordings(merged)

    expect(groups).toHaveLength(1)
    expect(groups[0].displayVenue).toBe('Orpheum Theatre')
    expect(groups[0].displayLocation).toBe('San Francisco, California')
    expect(splitConcertVenueLocation(first).venue).toBe('Orpheum Theatre')
  })

  it('canonicalizes concert dates for known Orpheum shows', () => {
    const orpheumSbd = { ...recording('orpheum-sbd'), date: '1976-07-12', venue: 'Orpheum Theatre', location: 'San Francisco, CA', source: 'Soundboard' }
    const orpheumAud = { ...recording('orpheum-aud'), date: '1976-07-12T00:00:00Z', venue: 'Orpheum Theater', location: 'San Francisco, California', source: 'Audience' }
    const winterland = { ...recording('other'), date: '1976-07-12', venue: 'Winterland', location: 'San Francisco, CA', title: 'Grateful Dead Live' }

    const groups = groupConcertRecordings([orpheumSbd, orpheumAud, winterland])
    expect(groups).toHaveLength(2)
    expect(groups[0].date).toBe('1976-07-12')
    expect(groups[0].venue).toBe('Orpheum Theatre')
    expect(groups[0].recordings).toHaveLength(2)
    expect(groups[1].date).toBe('1976-07-12')
    expect(groups[1].venue).toBe('Winterland')
    expect(groups[1].recordings).toHaveLength(1)
  })

  it('keeps six distinct Orpheum concert dates separate and preserves 50 identifiers', () => {
    const recordings = Array.from({ length: 50 }, (_, index) => {
      const dates = ['1976-07-12', '1976-07-13', '1976-07-14', '1976-07-15', '1976-07-16', '1976-07-17']
      return {
        ...recording(`orpheum-${index}`),
        date: dates[index % dates.length],
        venue: index % 2 === 0 ? 'Orpheum Theatre' : 'Orpheum Theater',
        location: 'San Francisco, CA',
        source: index % 3 === 0 ? 'Soundboard' : 'Audience'
      }
    })

    const groups = groupConcertRecordings(recordings)
    expect(groups).toHaveLength(6)
    expect(new Set(recordings.map(item => item.identifier)).size).toBe(50)
  })
})