'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import styled from 'styled-components'
import AddStudioTrack from '@/app/components/AddStudioTrack'
import ArchivePlaybackActions from '@/app/components/ArchivePlaybackActions'
import { archiveTrackForDraft } from '@/lib/builder/archive-track'
import type { ArchiveItemRecording, ArchiveItemTrack } from '@/lib/archive/item-service'
import { getExploreRecordingHref } from './explore-search'

type Source = 'all' | 'audience' | 'soundboard' | 'matrix'
export type Performance = { recording: ArchiveItemRecording; track: ArchiveItemTrack; sourceType: Exclude<Source, 'all'> | null }
type SearchFilters = { query: string; yearFrom: string; yearTo: string; source: Source }

const Surface = styled.section`
  color: #34382d;
  background: #f7f1df;
  padding: 24px 0;
  border-top: 3px solid #075054;
  h2 { font: 400 1.8rem/1.2 Georgia, serif; margin: 0 0 14px; color: #075054; }
  p { line-height: 1.5; }
  form { display: grid; grid-template-columns: minmax(220px, 1fr) 110px 110px 150px auto; gap: 12px; align-items: end; }
  label { display: grid; gap: 6px; font-size: 0.78rem; font-weight: 700; }
  input, select { min-width: 0; width: 100%; min-height: 44px; border: 1px solid #79834b; border-radius: 3px; padding: 8px; background: #fffdf6; color: #34382d; font: inherit; }
  .song-primary-input input { min-height: 52px; font-size: 1.05rem; border-color: #075054; }
  button { min-height: 44px; border: 1px solid #075054; border-radius: 3px; padding: 8px 12px; background: #075054; color: #fffdf6; cursor: pointer; }
  button:disabled { opacity: 0.55; cursor: default; }
  a { color: #075054; }
  :focus-visible { outline: 2px solid #b85a38; outline-offset: 3px; }
  .searched-song { margin: 28px 0 0; color: #075054; font: 400 2rem/1.2 Georgia, serif; }
  .search-statistics { margin: 8px 0 0; color: #656b57; font-size: 0.76rem; }
  .song-sort-row { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 14px; }
  .song-sort-row label { font-size: 0.76rem; }
  .song-sort-row select { width: 112px; }
  @media (max-width: 900px) { form { grid-template-columns: minmax(0, 1fr) 112px 112px; } .song-primary-input { grid-column: 1 / -1; } .song-search-button { width: fit-content; } }
  @media (max-width: 700px) { form { grid-template-columns: repeat(2, minmax(0, 1fr)); } .song-primary-input { grid-column: 1 / -1; } }
`

const Results = styled.ol`
  list-style: none; margin: 12px 0 20px; padding: 0; border-top: 2px solid #075054;
  > li { padding: 20px 0; border-bottom: 1px solid #b5b39a; }
  h3 { margin: 4px 0 6px; color: #075054; font: 400 1.28rem/1.3 Georgia, serif; overflow-wrap: anywhere; }
  p { margin: 5px 0; font-size: 0.88rem; overflow-wrap: anywhere; }
  .performance-date { display: block; color: #9a482f; font: 700 0.82rem/1.4 ui-monospace, monospace; }
  .performance-context { color: #59604f; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
  .actions [role='status'] { color: #34382d; }
  details { margin: 14px 0 0 18px; }
  summary { min-height: 44px; display: flex; align-items: center; color: #075054; font-weight: 700; cursor: pointer; }
  details > div { margin-top: 8px; border-left: 2px solid #79834b; padding-left: 14px; }
  .performance-alternative { color: #59604f; }
`

const emptyFilters: SearchFilters = { query: '', yearFrom: '', yearTo: '', source: 'all' }

function isPerformance(value: unknown): value is Performance {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value as Performance
  if (!item.recording || typeof item.recording.identifier !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(item.recording.identifier)) return false
  if (!item.track || typeof item.track.id !== 'string' || !/^archive-sha256:[a-f0-9]{64}$/.test(item.track.id) || typeof item.track.title !== 'string') return false
  if (![item.recording.date ?? null, item.recording.venue ?? null, item.recording.location ?? null, item.recording.source ?? null].every(field => field === null || typeof field === 'string')) return false
  return (item.track.durationSeconds === null || (typeof item.track.durationSeconds === 'number' && Number.isFinite(item.track.durationSeconds))) &&
    (item.sourceType === null || ['audience', 'soundboard', 'matrix'].includes(item.sourceType))
}

function formatDuration(seconds: number | null): string {
  if (seconds === null) return 'Duration unknown'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

function formatPerformanceDate(value: string | null): string {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/)
  if (!match) return 'Date not listed'
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`)
  if (!Number.isFinite(date.getTime())) return 'Date not listed'
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date)
}

export function sortSongPerformances(performances: Performance[], sort: 'date' | 'duration'): Performance[] {
  return [...performances].sort((left, right) => {
    if (sort === 'duration') return (left.track.durationSeconds ?? Infinity) - (right.track.durationSeconds ?? Infinity)
    return (left.recording.date ?? '9999').localeCompare(right.recording.date ?? '9999')
  })
}

export function groupSongPerformances(performances: Performance[]): Performance[][] {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ')
  const keyFor = (item: Performance): string | null => {
    const rawDate = item.recording.date?.match(/^(\d{4}-\d{2}-\d{2})(?:T.*)?$/)?.[1]
    const date = rawDate ? new Date(`${rawDate}T00:00:00Z`) : null
    const venue = item.recording.venue && normalize(item.recording.venue)
    const location = item.recording.location ? normalize(item.recording.location) : ''
    const title = item.track.title && normalize(item.track.title.replace(/^gd\d{2,4}-\d{2}-\d{2}\s+t\d{1,3}\s+/i, '').replace(/^(?:track\s*)?\d{1,3}\s*[-.]\s+/i, ''))
    if (!rawDate || !date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== rawDate || !venue || !title) return null
    const show = item.recording.title?.match(/\b(early|late|matinee|evening)\s+(?:show|performance)\b/i)?.[1]?.toLowerCase() ?? ''
    return JSON.stringify([rawDate, venue, location, title, show])
  }
  const counts = new Map<string, number>()
  for (const item of performances) {
    const key = keyFor(item)
    if (!key) continue
    const recordingKey = JSON.stringify([key, item.recording.identifier])
    counts.set(recordingKey, (counts.get(recordingKey) ?? 0) + 1)
  }
  const ambiguous = new Set(performances.flatMap(item => {
    const key = keyFor(item)
    return key && (counts.get(JSON.stringify([key, item.recording.identifier])) ?? 0) > 1 ? [key] : []
  }))
  const groups = new Map<string, Performance[]>()
  performances.forEach((item, index) => {
    const key = keyFor(item)
    const groupKey = key && !ambiguous.has(key) ? key : `individual:${index}`
    const group = groups.get(groupKey) ?? []
    group.push(item)
    groups.set(groupKey, group)
  })
  return [...groups.values()]
}

export function PerformanceVersion({ performance, primary = false }: { performance: Performance; primary?: boolean }) {
  const { recording, track, sourceType } = performance
  const href = getExploreRecordingHref({ identifier: recording.identifier, title: null, year: null, date: recording.date ?? null, venue: null, artist: null, location: null, source: null, collectionInfo: [] })
  return <div className='performance-version'>
    {primary && <time className='performance-date'>{formatPerformanceDate(recording.date ?? null)}</time>}
    {primary && <h3>{recording.venue ?? recording.location ?? 'Venue not listed'}</h3>}
    <p className='performance-context'>{[track.title, recording.location, sourceType ? `${sourceType} recording` : null, formatDuration(track.durationSeconds)].filter(Boolean).join(' · ')}</p>
    {!primary && <p className='performance-alternative'>{[formatPerformanceDate(recording.date ?? null), recording.venue, recording.location, recording.title ?? recording.identifier].filter(Boolean).join(' · ')}</p>}
    <div className='actions'>
      <ArchivePlaybackActions recording={recording} tracks={[track]} />
      <AddStudioTrack track={archiveTrackForDraft(recording, track)} title={track.title ?? 'track'} />
      <Link href={href}>Recording details</Link>
    </div>
  </div>
}

export default function SongDiscovery() {
  const [draft, setDraft] = useState<SearchFilters>(emptyFilters)
  const [submitted, setSubmitted] = useState<SearchFilters>(emptyFilters)
  const [performances, setPerformances] = useState<Performance[]>([])
  const [nextPage, setNextPage] = useState<number | null>(null)
  const [checked, setChecked] = useState(0)
  const [sort, setSort] = useState<'date' | 'duration'>('date')
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const generation = useRef(0)

  useEffect(() => () => { generation.current += 1; request.current?.abort() }, [])

  const search = async (filters: SearchFilters, page: number) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const currentGeneration = ++generation.current
    if (page === 1) { setPerformances([]); setChecked(0); setNextPage(null); setSubmitted(filters) }
    setStatus('loading')
    setError('')
    const query = new URLSearchParams({ q: filters.query.trim(), page: String(page), source: filters.source })
    if (filters.yearFrom) query.set('yearFrom', filters.yearFrom)
    if (filters.yearTo) query.set('yearTo', filters.yearTo)
    try {
      const response = await fetch(`/api/songs?${query}`, { cache: 'no-store', signal: controller.signal })
      const payload: unknown = await response.json()
      if (!response.ok || !payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error(response.status === 429 ? 'Song search is busy. Please try again shortly.' : 'Song search is temporarily unavailable')
      const result = payload as { performances?: unknown; nextPage?: unknown; candidatesChecked?: unknown }
      if (!Array.isArray(result.performances) || !result.performances.every(isPerformance) ||
        !(result.nextPage === null || result.nextPage === page + 1) || !Number.isInteger(result.candidatesChecked) || Number(result.candidatesChecked) < 0 || Number(result.candidatesChecked) > 8) throw new Error('Unable to read song results')
      const validatedPerformances = result.performances
      if (controller.signal.aborted || generation.current !== currentGeneration) return
      setPerformances(previous => {
        const existing = page === 1 ? [] : previous
        const seen = new Set(existing.map(item => `${item.recording.identifier}:${item.track.id}`))
        return [...existing, ...validatedPerformances.filter(item => {
          const key = `${item.recording.identifier}:${item.track.id}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })]
      })
      setNextPage(result.nextPage as number | null)
      setChecked(previous => (page === 1 ? 0 : previous) + Number(result.candidatesChecked))
      setStatus('ready')
    } catch (caught) {
      if (controller.signal.aborted || generation.current !== currentGeneration) return
      setError(caught instanceof Error ? caught.message : 'Song search is temporarily unavailable')
      setStatus('error')
    } finally {
      if (request.current === controller) request.current = null
    }
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!draft.query.trim()) { setError('Enter a song title'); return }
    if ((draft.yearFrom && (!/^\d{4}$/.test(draft.yearFrom) || Number(draft.yearFrom) < 1965 || Number(draft.yearFrom) > 1995)) ||
      (draft.yearTo && (!draft.yearFrom || !/^\d{4}$/.test(draft.yearTo) || Number(draft.yearTo) < Number(draft.yearFrom) || Number(draft.yearTo) > 1995))) {
      setError('Enter a valid year or year range from 1965 to 1995')
      return
    }
    void search(draft, 1)
  }

  const groups = groupSongPerformances(sortSongPerformances(performances, sort))

  return <Surface aria-labelledby='song-search-heading'>
    <h2 id='song-search-heading'>Find a performance</h2>
    <form onSubmit={submit}>
      <label className='song-primary-input'>Song title<input type='search' value={draft.query} maxLength={120} onChange={event => setDraft({ ...draft, query: event.target.value })} /></label>
      <label>From year<input type='number' min='1965' max='1995' value={draft.yearFrom} onChange={event => setDraft({ ...draft, yearFrom: event.target.value })} /></label>
      <label>To year<input type='number' min='1965' max='1995' value={draft.yearTo} onChange={event => setDraft({ ...draft, yearTo: event.target.value })} /></label>
      <label>Source<select value={draft.source} onChange={event => setDraft({ ...draft, source: event.target.value as Source })}><option value='all'>All sources</option><option value='audience'>Audience</option><option value='soundboard'>Soundboard</option><option value='matrix'>Matrix</option></select></label>
      <button className='song-search-button' type='submit' disabled={status === 'loading'}>Search songs</button>
    </form>
    {submitted.query && status !== 'idle' && <h3 className='searched-song'>{submitted.query.trim()}</h3>}
    <p className='search-statistics' role='status' aria-live='polite'>{status === 'loading' ? 'Searching performances…' : status === 'ready' ? `${groups.length} performances · ${performances.length} versions · ${checked} recordings checked · coverage is partial` : ''}</p>
    {error && <p role='alert'>{error}</p>}
    {status === 'ready' && performances.length === 0 && <p>No verified performances in these recordings.</p>}
    {performances.length > 0 && <div className='song-sort-row'><label htmlFor='song-sort'>Sort</label><select id='song-sort' value={sort} onChange={event => setSort(event.target.value as 'date' | 'duration')}><option value='date'>Date</option><option value='duration'>Duration</option></select></div>}
    <Results>
      {groups.map(group => <li key={`${group[0].recording.identifier}:${group[0].track.id}`}>
        <PerformanceVersion performance={group[0]} primary />
        {group.length > 1 && <details><summary>{group.length - 1} alternative {group.length === 2 ? 'recording' : 'recordings'}</summary>
          {group.slice(1).map(item => <PerformanceVersion key={`${item.recording.identifier}:${item.track.id}`} performance={item} />)}
        </details>}
      </li>)}
    </Results>
    {nextPage !== null && <button type='button' disabled={status === 'loading'} onClick={() => void search(submitted, nextPage)}>Load more</button>}
  </Surface>
}