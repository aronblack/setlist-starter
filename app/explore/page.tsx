'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  appendUniqueRecordings,
  buildExploreSearchUrl,
  getExploreItemTitle,
  getSafeSearchError,
  isExploreSearchPayload,
  normalizeExploreFilters,
  type ExploreDraft,
  type ExploreFilters,
  type ExploreItem
} from './explore-search'
import {
  Alert,
  CardIdentifier,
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
  const [draft, setDraft] = useState<ExploreDraft>(EMPTY_DRAFT)
  const [submittedFilters, setSubmittedFilters] = useState<ExploreFilters>(EMPTY_FILTERS)
  const [items, setItems] = useState<ExploreItem[]>([])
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
    setNextPage(null)
    setTotal(null)
    setStatus('initialLoading')
    setError(null)
    try {
      const payload = await requestExplorePage(filters, 1, controller.signal)
      if (requests.current.generation !== generation || controller.signal.aborted) return
      setItems(payload.items)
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
            : `${items.length} recordings loaded`

  return (
    <ExploreShell>
      <ExploreHeader>
        <p>ARCHIVE INDEX / GRATEFUL DEAD</p>
        <h1>Explore recordings</h1>
      </ExploreHeader>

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
        <span>{total === null ? `${items.length} recordings loaded` : `Showing ${items.length} of ${total} recordings`}</span>
        <StatusText aria-live='polite' aria-atomic='true'>{statusMessage}</StatusText>
      </ResultSummary>

      {error && <Alert role='alert'>{error}</Alert>}
      {status === 'error' && <FilterActions><FormButton type='button' $secondary onClick={() => void startSearch(submittedFilters)}>Retry search</FormButton></FilterActions>}

      <ResultList aria-label='Recording search results'>
        {items.map(item => {
          const year = item.year ?? 'unknown'
          const date = item.date ?? 'unknown'
          const showHref = `/shows/${encodeURIComponent(year)}/${encodeURIComponent(date)}/${encodeURIComponent(item.identifier)}`
          const metadata = [item.date, item.venue, item.location, item.artist].filter((value): value is string => Boolean(value))

          return (
            <RecordingListItem key={item.identifier}>
              <RecordingCard href={showHref}>
                <CardTitle>{getExploreItemTitle(item)}</CardTitle>
                {metadata.length > 0 && <CardMetadata>{metadata.join(' | ')}</CardMetadata>}
                {item.source && <CardMetadata>Source: {item.source}</CardMetadata>}
                <CardIdentifier>Recording ID: {item.identifier}</CardIdentifier>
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
    </ExploreShell>
  )
}
