import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const cache = vi.hoisted(() => ({
  values: new Map<string, unknown>(),
  get: vi.fn(async (key: string) => cache.values.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => { cache.values.set(key, value) })
}))
vi.mock('@/lib/kv', () => ({ default: cache }))

import { diversifyCandidates, matchesSongTitle, recordingSourceType } from '../lib/archive/song-search'
import { GET } from '../app/api/songs/route'
import { archiveTrackForDraft } from '../lib/builder/archive-track'
import { eligibleArchiveEntries } from '../lib/player/archive-queue'
import cornellCapture from './fixtures/archive/archive-cornell.compact.json'

const titles = ['Eyes of the World', 'Dark Star', 'Scarlet Begonias', 'Morning Dew', 'China Cat Sunflower']
const filters = { query: 'Dark Star', yearFrom: '1972', yearTo: '1977', source: 'all' as const, page: 1 }
let searchSongPerformances: typeof import('../lib/archive/song-search').searchSongPerformances

beforeEach(async () => {
  vi.resetModules()
  cache.values.clear()
  cache.get.mockClear()
  cache.set.mockClear()
  searchSongPerformances = (await import('../lib/archive/song-search')).searchSongPerformances
})
afterEach(() => vi.unstubAllGlobals())

function archiveFetch(title = 'Dark Star') {
  return vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input))
    if (url.pathname === '/advancedsearch.php') return Response.json({ response: { numFound: 80, start: 0, docs: [
      { identifier: 'gd1972-01-01.aud' }, { identifier: 'gd1972-01-01.aud' }, { identifier: 'gd1973-01-01.sbd' }
    ] } })
    const identifier = url.pathname.split('/').pop()!
    return Response.json({ metadata: {
      identifier, title: 'Recording', date: identifier.includes('1972') ? '1972-01-01' : '1973-01-01',
      venue: 'Venue', location: 'Location', source: identifier.includes('aud') ? 'Audience' : 'Soundboard', collection: ['GratefulDead']
    }, files: [{ name: 'track.mp3', source: 'original', title, length: '123' }] })
  })
}

describe('song search', () => {
  it.each(titles)('matches a verified track title for %s', title => {
    expect(matchesSongTitle(`gd77-05-08 t01 ${title}`, title)).toBe(true)
    expect(matchesSongTitle(`${title} -> Other Song`, title)).toBe(true)
    expect(matchesSongTitle(`${title} Orchestra`, title)).toBe(false)
  })

  it('classifies only recognizable sources without inventing a mixed category', () => {
    expect(recordingSourceType('Audience recording')).toBe('audience')
    expect(recordingSourceType('SBD master')).toBe('soundboard')
    expect(recordingSourceType('Matrix recording')).toBe('matrix')
    expect(recordingSourceType('audience and soundboard')).toBeNull()
    expect(recordingSourceType(null)).toBeNull()
    expect(recordingSourceType('Transferred from an audience source', 'gd1974-03-23.sbd.clugston-orf.1995.sbeok.shnf')).toBe('soundboard')
    expect(recordingSourceType('Audience recording', 'gd1974-03-23.sbd.clugston-orf.1995.sbeok.shnf')).toBeNull()
    expect(recordingSourceType(null, 'gd1974-03-23.sbd.aud.example')).toBeNull()
  })

  it('uses a bounded candidate search and verifies titles against recording tracks', async () => {
    const fetchMock = archiveFetch('Dark Star -> Morning Dew')
    vi.stubGlobal('fetch', fetchMock)
    const result = await searchSongPerformances(filters, new AbortController().signal)
    expect(result.performances).toHaveLength(2)
    expect(result.performances.every(item => matchesSongTitle(item.track.title!, filters.query))).toBe(true)
    expect(result.performances.every(item => /^archive-sha256:[a-f0-9]{64}$/.test(item.track.id!))).toBe(true)
    expect(result.candidatesChecked).toBe(2)
    expect(result.nextPage).toBe(2)
    expect(result.partial).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls.every(([input]) => {
      const path = new URL(String(input)).pathname
      return path === '/advancedsearch.php' || path.startsWith('/metadata/')
    })).toBe(true)
    const searchUrl = new URL(String(fetchMock.mock.calls[0][0]))
    expect(searchUrl.searchParams.get('rows')).toBe('40')
    expect(searchUrl.searchParams.get('q')).toContain('description:"Dark Star"')
    expect(searchUrl.searchParams.get('q')).toContain('1972-01-01')
    expect(searchUrl.searchParams.get('q')).toContain('1977-12-31')
    expect(JSON.stringify(result)).not.toContain('track.mp3')
    const performance = result.performances[0]
    expect(archiveTrackForDraft(performance.recording, performance.track).identity?.trackId).toBe(performance.track.id)
    const queue = await eligibleArchiveEntries(performance.recording, [performance.track], new AbortController().signal, () => 'entry')
    expect(queue.entries[0]).toMatchObject({ recordingId: performance.recording.identifier, trackId: performance.track.id })
  })

  it.each(titles)('returns a verified performance for %s when a candidate contains it', async title => {
    vi.stubGlobal('fetch', archiveFetch(title))
    const result = await searchSongPerformances({ ...filters, query: title }, new AbortController().signal)
    expect(result.performances).toHaveLength(2)
    expect(result.performances.every(item => item.track.title === title && item.track.id)).toBe(true)
  })

  it('does not return recording-level matches without a matching track', async () => {
    vi.stubGlobal('fetch', archiveFetch('Unrelated Song'))
    const result = await searchSongPerformances(filters, new AbortController().signal)
    expect(result.performances).toEqual([])
    expect(result.nextPage).toBe(2)
  })

  it('distributes candidates across dates and preserves alternatives for later pages', () => {
    const candidates = [
      { identifier: 'first-a', date: '1974-03-23T00:00:00Z' },
      { identifier: 'first-b', date: '1974-03-23' },
      { identifier: 'first-c', date: '1974-03-23' },
      { identifier: 'second-a', date: '1974-03-24' },
      { identifier: 'second-b', date: '1974-03-24' },
      { identifier: 'third-a', date: '1974-03-25' },
      { identifier: 'third-a', date: '1974-03-25' }
    ]
    expect(diversifyCandidates(candidates)).toEqual(['first-a', 'second-a', 'third-a', 'first-b', 'second-b', 'first-c'])
  })

  it('continues through all candidates in the same window on load more', async () => {
    const documents = Array.from({ length: 16 }, (_, index) => ({
      identifier: `gd1974-03-${index < 12 ? '23' : '24'}.aud.${index}`,
      date: index < 12 ? '1974-03-23' : '1974-03-24'
    }))
    const fetchMock = vi.fn<typeof fetch>(async input => {
      const url = new URL(String(input))
      if (url.pathname === '/advancedsearch.php') return Response.json({ response: { numFound: 16, start: 0, docs: documents } })
      const identifier = url.pathname.split('/').pop()!
      return Response.json({ metadata: { identifier, date: identifier.includes('-23.') ? '1974-03-23' : '1974-03-24', venue: 'Venue', source: 'Audience', collection: ['GratefulDead'] }, files: [{ name: 'track.mp3', source: 'original', title: 'Scarlet Begonias' }] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const first = await searchSongPerformances({ ...filters, query: 'Scarlet Begonias' }, new AbortController().signal)
    const second = await searchSongPerformances({ ...filters, query: 'Scarlet Begonias', page: 2 }, new AbortController().signal)
    expect(first.nextPage).toBe(2)
    expect(second.nextPage).toBeNull()
    expect(new Set(first.performances.map(item => item.recording.date)).size).toBe(2)
    expect(new Set([...first.performances, ...second.performances].map(item => item.recording.identifier)).size).toBe(16)
    expect(fetchMock).toHaveBeenCalledTimes(18)
  })

  it('checks each returned recording date against the requested year range', async () => {
    vi.stubGlobal('fetch', archiveFetch())
    const result = await searchSongPerformances({ ...filters, yearFrom: '1973', yearTo: '1973' }, new AbortController().signal)
    expect(result.performances).toHaveLength(1)
    expect(result.performances[0].recording.date).toBe('1973-01-01')
  })

  it('does not use a cached projection with an unsafe recording link', async () => {
    cache.values.set('archive:song-item:v1:gd1972-01-01.aud', {
      expires: Date.now() + 30_000,
      item: { recording: { identifier: 'gd1972-01-01.aud', itemUrl: 'https://example.test/unsafe' }, availability: 'unverified', tracks: [] }
    })
    const fetchMock = archiveFetch()
    vi.stubGlobal('fetch', fetchMock)
    const result = await searchSongPerformances(filters, new AbortController().signal)
    expect(result.performances).toHaveLength(2)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('finds Morning Dew in the captured Cornell track metadata', async () => {
    const identifier = cornellCapture.metadata.identifier
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async input => new URL(String(input)).pathname === '/advancedsearch.php'
      ? Response.json({ response: { numFound: 1, start: 0, docs: [{ identifier }] } })
      : Response.json(cornellCapture)))
    const result = await searchSongPerformances({ ...filters, query: 'Morning Dew', yearFrom: null, yearTo: null }, new AbortController().signal)
    expect(result.performances).toHaveLength(1)
    expect(result.performances[0].track.title).toBe('Morning Dew')
    expect(result.performances[0].recording.identifier).toBe(identifier)
  })

  it('filters source types and reuses cached public recording projections', async () => {
    const fetchMock = archiveFetch()
    vi.stubGlobal('fetch', fetchMock)
    const first = await searchSongPerformances({ ...filters, source: 'audience' }, new AbortController().signal)
    expect(first.performances).toHaveLength(1)
    expect(first.performances[0].sourceType).toBe('audience')
    const second = await searchSongPerformances({ ...filters, source: 'soundboard' }, new AbortController().signal)
    expect(second.performances).toHaveLength(1)
    expect(second.performances[0].sourceType).toBe('soundboard')
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('rejects invalid filters before calling Archive', async () => {
    const fetchMock = archiveFetch()
    vi.stubGlobal('fetch', fetchMock)
    const response = await GET(new NextRequest('https://app.test/api/songs?q=Dark+Star&yearFrom=1989&yearTo=1977'))
    expect(response.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('propagates a failed candidate lookup instead of returning a successful empty result', async () => {
    const fetchMock = vi.fn<typeof fetch>(async input => new URL(String(input)).pathname === '/advancedsearch.php'
      ? Response.json({ response: { numFound: 1, start: 0, docs: [{ identifier: 'gd1972-01-01.aud' }] } })
      : new Response(null, { status: 403 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(searchSongPerformances(filters, new AbortController().signal)).rejects.toThrow('Recording details could not be loaded')
  })

  it('rejects candidate metadata belonging to a different recording', async () => {
    const fetchMock = vi.fn<typeof fetch>(async input => new URL(String(input)).pathname === '/advancedsearch.php'
      ? Response.json({ response: { numFound: 1, start: 0, docs: [{ identifier: 'gd1972-01-01.aud' }] } })
      : Response.json({ metadata: { identifier: 'different-recording' }, files: [{ name: 'track.mp3', title: 'Dark Star' }] }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(searchSongPerformances(filters, new AbortController().signal)).rejects.toThrow('Recording details could not be loaded')
  })
})