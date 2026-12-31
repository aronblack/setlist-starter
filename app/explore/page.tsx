'use client'

import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import type { FormEvent } from 'react'
import SongDiscovery from './song-discovery'
import {
  appendUniqueRecordings,
  buildExploreSearchUrl,
  classifyExploreSource,
  formatExploreConcertDate,
  formatExploreConcertTitle,
  groupConcertRecordings,
  exploreModeFromParameter,
  getExploreRecordingHref,
  getSafeSearchError,
  isExploreSearchPayload,
  normalizeExploreFilters,
  type ExploreDraft,
  type ExploreFilters,
  type ExploreItem
} from './explore-search'
import {
  Alert,
  CardMetadata,
  CardTitle,
  ExploreForm,
  ExploreHeader,
  FilterFieldset,
  ExploreShell,
  Field,
  FilterActions,
  FilterGrid,
  FilterInput,
  FormButton,
  FormLabel,
  LoadMoreRow,
  RecordingCard,
  RecordingListItem,
  ResultList,
  ResultSummary,
  ScopeNote,
  StatusText,
  ValidationMessage
} from './explore.styles'

type ExploreStatus = 'initialLoading' | 'loadMoreLoading' | 'ready' | 'empty' | 'error' | 'loadMoreError'

const EMPTY_DRAFT: ExploreDraft = { q: '', year: '', date: '' }
const EMPTY_FILTERS: ExploreFilters = { q: null, year: null, date: null }

async function requestExplorePage(filters: ExploreFilters, page: number, signal: AbortSignal) {
  const response = await fetch(buildExploreSearchUrl(filters, page), { cache: 'no-store', signal })
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error('Unable to read recording search results')
  }

  if (!response.ok) {
    throw new Error(getSafeSearchError(payload) ?? 'Recording search is temporarily unavailable')
  }
  if (!isExploreSearchPayload(payload, page)) {
    throw new Error('Unable to read recording search results')
  }
  return payload
}

export default function ExplorePage() {
  return <Suspense fallback={<ExploreShell><StatusText role='status'>Loading discovery...</StatusText></ExploreShell>}><ExploreContent /></Suspense>
}

function ExploreContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const mode = exploreModeFromParameter(searchParams.get('mode'))

  const [draft, setDraft] = useState<ExploreDraft>(EMPTY_DRAFT)
  const [submittedFilters, setSubmittedFilters] = useState<ExploreFilters>(EMPTY_FILTERS)
  const [items, setItems] = useState<ExploreItem[]>([])
  const [rawRecordingCount, setRawRecordingCount] = useState(0)
  const [nextPage, setNextPage] = useState<number | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [status, setStatus] = useState<ExploreStatus>('initialLoading')
  const [error, setError] = useState<string | null>(null)
  const requests = useRef<{
    generation: number
    search: AbortController | null
    more: AbortController | null
  }>({ generation: 0, search: null, more: null })
  const validation = normalizeExploreFilters(draft)

  const startSearch = useCallback(async (filters: ExploreFilters) => {
    const active = requests.current
    active.generation += 1
    active.search?.abort()
    active.more?.abort()
    active.search = null
    active.more = null
    const generation = active.generation
    const controller = new AbortController()
    active.search = controller

    setSubmittedFilters(filters)
    setItems([])
    setRawRecordingCount(0)
    setNextPage(null)
    setTotal(null)
    setStatus('initialLoading')
    setError(null)
    try {
      const payload = await requestExplorePage(filters, 1, controller.signal)
      if (requests.current.generation !== generation || controller.signal.aborted) return
      setItems(payload.items)
      setRawRecordingCount(payload.items.length)
      setNextPage(payload.nextPage)
      setTotal(payload.total)
      setStatus(payload.items.length > 0 ? 'ready' : 'empty')
    } catch (caught) {
      if (controller.signal.aborted || (caught instanceof Error && caught.name === 'AbortError')) return
      if (requests.current.generation !== generation) return
      setError(caught instanceof Error ? caught.message : 'Recording search is temporarily unavailable')
      setStatus('error')
    } finally {
      if (requests.current.search === controller) requests.current.search = null
    }
  }, [])

  const loadMore = async () => {
    if (nextPage === null || requests.current.more !== null) return
    const page = nextPage
    const controller = new AbortController()
    const generation = requests.current.generation
    requests.current.more = controller
    setStatus('loadMoreLoading')
    setError(null)

    try {
      const payload = await requestExplorePage(submittedFilters, page, controller.signal)
      if (requests.current.generation !== generation || controller.signal.aborted) return
      setItems(current => appendUniqueRecordings(current, payload.items))
      setRawRecordingCount(current => current + payload.items.length)
      setNextPage(payload.nextPage)
      setTotal(payload.total)
      setStatus(payload.items.length > 0 || items.length > 0 ? 'ready' : 'empty')
    } catch (caught) {
      if (controller.signal.aborted || (caught instanceof Error && caught.name === 'AbortError')) return
      if (requests.current.generation !== generation) return
      setError(caught instanceof Error ? caught.message : 'Unable to load more recordings')
      setStatus('loadMoreError')
    } finally {
      if (requests.current.more === controller) {
        requests.current.more = null
      }
    }
  }

  useEffect(() => {
    const activeRequests = requests.current
    activeRequests.generation += 1
    activeRequests.search?.abort()
    activeRequests.more?.abort()
    activeRequests.search = null
    activeRequests.more = null

    const generation = activeRequests.generation
    const controller = new AbortController()
    activeRequests.search = controller

    void (async () => {
      try {
        const payload = await requestExplorePage(EMPTY_FILTERS, 1, controller.signal)
        if (activeRequests.generation !== generation || controller.signal.aborted) return
        setItems(payload.items)
        setRawRecordingCount(payload.items.length)
        setNextPage(payload.nextPage)
        setTotal(payload.total)
        setStatus(payload.items.length > 0 ? 'ready' : 'empty')
      } catch (caught) {
        if (controller.signal.aborted || (caught instanceof Error && caught.name === 'AbortError')) return
        if (activeRequests.generation !== generation) return
        setError(caught instanceof Error ? caught.message : 'Recording search is temporarily unavailable')
        setStatus('error')
      } finally {
        if (activeRequests.search === controller) activeRequests.search = null
      }
    })()

    return () => {
      activeRequests.generation += 1
      const activeSearch = activeRequests.search
      const activeMore = activeRequests.more
      activeSearch?.abort()
      activeMore?.abort()
      if (activeRequests.search === activeSearch) activeRequests.search = null
      if (activeRequests.more === activeMore) activeRequests.more = null
    }
  }, [startSearch])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const result = normalizeExploreFilters(draft)
    if (!result.filters || result.error) return
    void startSearch(result.filters)
  }

  const reset = () => {
    setDraft(EMPTY_DRAFT)
    void startSearch(EMPTY_FILTERS)
  }

  const concertGroups = groupConcertRecordings(items)
  const uniqueConcertCount = concertGroups.length
  const statusMessage = status === 'initialLoading'
    ? 'Searching recording metadata'
    : status === 'loadMoreLoading'
      ? 'Loading more recordings'
      : status === 'empty'
        ? 'No recordings found'
        : status === 'error'
          ? 'Recording search failed'
          : status === 'loadMoreError'
            ? 'Could not load the next page'
            : 'Ready'

  return (
    <ExploreShell>
      <ExploreHeader>
        <p>ARCHIVE INDEX / GRATEFUL DEAD</p>
        <h1>Explore recordings</h1>
      </ExploreHeader>

      <FilterActions aria-label='Discovery mode'>
        <FormButton type='button' $secondary={mode !== 'concerts'} aria-pressed={mode === 'concerts'} onClick={() => router.replace('/explore', { scroll: false })}>Concerts</FormButton>
        <FormButton type='button' $secondary={mode !== 'songs'} aria-pressed={mode === 'songs'} onClick={() => router.replace('/explore?mode=songs', { scroll: false })}>Songs</FormButton>
      </FilterActions>

      {mode === 'songs' ? <SongDiscovery /> : <>
      <ExploreForm onSubmit={handleSubmit} noValidate aria-describedby={validation.error ? 'explore-validation' : undefined}>
        <FilterFieldset>
          <legend>Filter recordings</legend>
          <FilterGrid>
            <Field>
              <FormLabel htmlFor='recording-query'>Recording, venue, or artist</FormLabel>
              <FilterInput
                id='recording-query'
                name='q'
                type='search'
                maxLength={120}
                value={draft.q}
                onChange={event => setDraft(current => ({ ...current, q: event.target.value }))}
                autoComplete='off'
                aria-invalid={validation.errorField === 'q'}
                aria-describedby={validation.errorField === 'q' ? 'explore-validation' : undefined}
              />
            </Field>
            <Field>
              <FormLabel htmlFor='recording-year'>Year</FormLabel>
              <FilterInput
                id='recording-year'
                name='year'
                type='number'
                min='1965'
                max='1995'
                step='1'
                inputMode='numeric'
                value={draft.year}
                onChange={event => setDraft(current => ({ ...current, year: event.target.value }))}
                aria-invalid={validation.errorField === 'year'}
                aria-describedby={validation.errorField === 'year' ? 'explore-validation' : undefined}
              />
            </Field>
            <Field>
              <FormLabel htmlFor='recording-date'>Exact date</FormLabel>
              <FilterInput
                id='recording-date'
                name='date'
                type='date'
                value={draft.date}
                onChange={event => setDraft(current => ({ ...current, date: event.target.value }))}
                aria-invalid={validation.errorField === 'date'}
                aria-describedby={validation.errorField === 'date' ? 'explore-validation' : undefined}
              />
            </Field>
          </FilterGrid>
        </FilterFieldset>

        {validation.error && <ValidationMessage id='explore-validation' role='alert'>{validation.error}</ValidationMessage>}

        <FilterActions>
          <FormButton type='submit' disabled={!validation.filters || Boolean(validation.error)}>
            Search
          </FormButton>
          <FormButton type='button' $secondary onClick={reset}>
            Reset
          </FormButton>
        </FilterActions>
      </ExploreForm>

      <ScopeNote>Recording-level metadata only; listed recordings do not verify individual song performances.</ScopeNote>

      <ResultSummary>
        <span>{total === null ? `${uniqueConcertCount} concerts · ${items.length} unique recording versions` : `${uniqueConcertCount} concerts · ${items.length} unique recording versions · ${rawRecordingCount} records retrieved · ${total} total Archive recordings${nextPage === null && rawRecordingCount >= total ? ' · complete' : ''}`}</span>
        <StatusText aria-live='polite' aria-atomic='true'>{statusMessage}</StatusText>
      </ResultSummary>

      {error && <Alert role='alert'>{error}</Alert>}
      {status === 'error' && <FilterActions><FormButton type='button' $secondary onClick={() => void startSearch(submittedFilters)}>Retry search</FormButton></FilterActions>}

      <ResultList aria-label='Concert search results'>
        {concertGroups.map(group => {
          const primary = group.recordings[0]
          const date = formatExploreConcertDate(group.date)
          const venue = group.displayVenue || primary.venue
          const location = group.displayLocation || primary.location

          return (
            <RecordingListItem key={group.key}>
              <RecordingCard>
                {date && <span className='concert-date'>{date}</span>}
                <CardTitle>{venue || formatExploreConcertTitle(primary)}</CardTitle>
                {location && <CardMetadata>{location}</CardMetadata>}
                <CardMetadata>{group.recordings.length} recording {group.recordings.length === 1 ? 'version' : 'versions'} loaded</CardMetadata>
                {group.recordings.length > 1 && <details className='concert-alternatives'>
                  <summary>{group.recordings.length} recording alternatives <span className='concert-chevron' aria-hidden='true'>⌄</span></summary>
                  <ul>
                    {group.recordings.map(item => {
                      const source = classifyExploreSource(item)
                      const transfer = item.source && !/^fav-/i.test(item.source) && !item.collectionInfo.includes(item.source) ? item.source : null
                      return (
                        <li key={item.identifier}>
                          <strong>{source}</strong>
                          {transfer && <span>{transfer}</span>}
                          <small>Recording ID: {item.identifier}</small>
                          <a href={getExploreRecordingHref(item)}>View recording</a>
                        </li>
                      )
                    })}
                  </ul>
                </details>}
                {group.recordings.length === 1 && <a className='concert-detail-link' href={getExploreRecordingHref(primary)}>View recording</a>}
              </RecordingCard>
            </RecordingListItem>
          )
        })}
      </ResultList>

      {status === 'empty' && <StatusText>No recordings match these filters.</StatusText>}

      {nextPage !== null && (
        <LoadMoreRow>
          <FormButton type='button' $secondary onClick={() => void loadMore()} disabled={status === 'initialLoading' || status === 'loadMoreLoading'}>
            {status === 'loadMoreLoading' ? 'Loading…' : status === 'loadMoreError' ? 'Retry loading more' : 'Load more'}
          </FormButton>
        </LoadMoreRow>
      )}
      </>}
    </ExploreShell>
  )
}
