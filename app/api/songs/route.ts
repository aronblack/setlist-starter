import { NextRequest, NextResponse } from 'next/server'
import { searchSongPerformances } from '@/lib/archive/song-search'
import type { SongSource } from '@/lib/archive/song-search'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

let windowStart = 0
let requestsInWindow = 0
let activeSearches = 0

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const page = params.get('page') ?? '1'
  const query = params.get('q')?.trim() ?? ''
  const yearFrom = params.get('yearFrom')?.trim() || null
  const yearTo = params.get('yearTo')?.trim() || null
  const source = params.get('source') ?? 'all'
  if (!query || query.length > 120 || !/[\p{L}\p{N}]/u.test(query) || !/^[1-9]\d*$/.test(page) || Number(page) > 100 ||
    !['all', 'audience', 'soundboard', 'matrix'].includes(source) ||
    (yearFrom !== null && (!/^\d{4}$/.test(yearFrom) || Number(yearFrom) < 1965 || Number(yearFrom) > 1995)) ||
    (yearTo !== null && (!yearFrom || !/^\d{4}$/.test(yearTo) || Number(yearTo) < Number(yearFrom) || Number(yearTo) > 1995))) {
    return NextResponse.json({ error: 'Invalid song search' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }
  const now = Date.now()
  if (now < windowStart || now - windowStart >= 60_000) { windowStart = now; requestsInWindow = 0 }
  if (requestsInWindow >= 12 || activeSearches >= 2) {
    return NextResponse.json({ error: 'Song search is busy. Please try again shortly.' }, { status: 429, headers: { 'Cache-Control': 'no-store' } })
  }
  requestsInWindow += 1
  activeSearches += 1
  try {
    const result = await searchSongPerformances({ query, yearFrom, yearTo, source: source as SongSource, page: Number(page) }, request.signal)
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Song search is temporarily unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  } finally {
    activeSearches -= 1
  }
}