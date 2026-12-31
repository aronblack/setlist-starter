import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import SongDiscovery, { groupSongPerformances, PerformanceVersion, sortSongPerformances } from '../app/explore/song-discovery'
import type { Performance } from '../app/explore/song-discovery'

vi.mock('../app/components/PlaybackProvider', () => ({
  usePlaybackController: () => ({}),
  usePlaybackRuntimeStatus: () => 'ready'
}))

function performance(identifier: string, date: string | null, durationSeconds: number | null): Performance {
  return {
    recording: { identifier, date, itemUrl: null },
    track: { id: `archive-sha256:${'a'.repeat(64)}`, title: 'Dark Star', discNumber: null, trackNumber: 1, durationSeconds, order: 1 },
    sourceType: null
  }
}

describe('song discovery', () => {
  it('renders the song, year range and source filters', () => {
    const markup = renderToStaticMarkup(<SongDiscovery />)
    expect(markup).toContain('Song title')
    expect(markup).toContain('From year')
    expect(markup).toContain('To year')
    expect(markup).toContain('Audience')
    expect(markup).toContain('Soundboard')
    expect(markup).toContain('Matrix')
  })

  it('sorts loaded performances by duration or date without mutating them', () => {
    const input = [performance('unknown', null, null), performance('long', '1977-05-08', 900), performance('short', '1972-08-27', 60)]
    expect(sortSongPerformances(input, 'duration').map(item => item.recording.identifier)).toEqual(['short', 'long', 'unknown'])
    expect(sortSongPerformances(input, 'date').map(item => item.recording.identifier)).toEqual(['short', 'long', 'unknown'])
    expect(input.map(item => item.recording.identifier)).toEqual(['unknown', 'long', 'short'])
  })

  it('groups March 1974 recording alternatives as they arrive while preserving each identity', () => {
    const first = performance('gd1974-03-23.sbd.first', '1974-03-23T00:00:00Z', 640)
    first.recording.venue = 'Cow Palace'
    first.recording.location = 'Daly City, CA'
    first.track.title = 'Scarlet Begonias'
    const alternative = performance('gd1974-03-23.aud.second', '1974-03-23', 655)
    alternative.recording.venue = 'Cow Palace'
    alternative.recording.location = 'Daly City, CA'
    alternative.track.title = 'gd74-03-23 t05 Scarlet Begonias'
    const later = performance('gd1974-05-17.sbd.third', '1974-05-17', 600)
    later.recording.venue = 'PNE Coliseum'
    later.track.title = 'Scarlet Begonias'
    expect(groupSongPerformances([first, later])).toHaveLength(2)
    const groups = groupSongPerformances([first, later, alternative])
    expect(groups).toHaveLength(2)
    expect(groups[0].map(item => item.recording.identifier)).toEqual([first.recording.identifier, alternative.recording.identifier])
    expect(groups[0].map(item => item.track.durationSeconds)).toEqual([640, 655])
    for (const version of groups[0]) {
      const markup = renderToStaticMarkup(<PerformanceVersion performance={version} />)
      expect(markup).toContain('aria-label="Play ')
      expect(markup).toContain('aria-label="Add ')
      expect(markup).toContain('to queue"')
      expect(markup).toContain('to setlist"')
      expect(markup).toContain(version.recording.identifier)
    }
  })

  it('keeps distinct venues, show times, unknown venues and repeated tracks separate', () => {
    const first = performance('first', '1974-03-23', 600)
    first.recording.venue = 'Cow Palace'
    first.track.title = 'Scarlet Begonias'
    const otherVenue = { ...first, recording: { ...first.recording, identifier: 'other-venue', venue: 'Other Venue' } }
    const otherLocation = { ...first, recording: { ...first.recording, identifier: 'other-location', location: 'Other City' } }
    const early = { ...first, recording: { ...first.recording, identifier: 'early', title: 'Early show' } }
    const late = { ...first, recording: { ...first.recording, identifier: 'late', title: 'Late show' } }
    const unknownVenue = { ...first, recording: { ...first.recording, identifier: 'unknown-venue', venue: null } }
    const repeated = { ...first, track: { ...first.track, id: `archive-sha256:${'b'.repeat(64)}` } }
    const alternate = { ...first, recording: { ...first.recording, identifier: 'alternate' } }
    expect(groupSongPerformances([first, otherVenue, otherLocation, early, late, unknownVenue, repeated, alternate])).toHaveLength(8)
  })
})