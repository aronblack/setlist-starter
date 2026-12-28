import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ServerStyleSheet } from 'styled-components'
import PlaybackProvider from '../app/components/PlaybackProvider'
import { ExpandedContent, PlaybackStatus, queueEntryLabel } from '../app/components/PersistentPlayer'
import { Dock, DockInner, Metadata, Panel, Status } from '../app/components/persistent-player.styles'
import type { PlaybackQueueEntry } from '../lib/player/types'
import { createDevToneQueue, isDevToneEntry } from '../lib/player/dev-tones'

describe('persistent player server rendering', () => {
  it('hides the empty dock and renders an initializing empty player with labeled controls', () => {
    const empty = renderToStaticMarkup(<PlaybackProvider><main>Page</main></PlaybackProvider>)
    expect(empty).not.toContain('aria-label="Playback controls"')

    const expanded = renderToStaticMarkup(<PlaybackProvider><ExpandedContent close={() => {}} /></PlaybackProvider>)
    expect(expanded).toContain('Your queue is empty.')
    expect(expanded).toContain('Initializing player')
    expect(expanded).toContain('aria-label="Close player"')
    expect(expanded).toContain('aria-label="Play" disabled=""')
    expect(expanded).not.toContain('Restart track')
    expect(expanded).toContain('aria-label="Seek position"')
    expect(expanded).toContain('aria-label="Playback volume"')
    expect(expanded).toContain('aria-valuetext="Duration unavailable"')
    expect(expanded).toContain('aria-valuetext="100 percent"')
    expect(expanded).toContain('aria-live="polite"')
    expect(expanded).toContain('aria-atomic="true"')
    expect(expanded).toContain('disabled=""')
  })

  it('distinguishes duplicate titles by position and available show details', () => {
    const entry: PlaybackQueueEntry = { entryId: 'first', recordingId: 'show', trackId: 'track', title: 'Same title', date: '1977-05-08', venue: 'Venue', durationSeconds: 100, sourceType: null }
    expect(queueEntryLabel(entry, 0, 2)).toBe('Same title, position 1 of 2, 1977-05-08, Venue')
    expect(queueEntryLabel({ ...entry, entryId: 'second', date: null, venue: null }, 1, 2)).toBe('Same title, position 2 of 2')
  })

  it('distinguishes generated development entries from Archive identities', () => {
    const tone = createDevToneQueue()[0]
    expect(isDevToneEntry(tone)).toBe(true)
    expect(isDevToneEntry({ ...tone, recordingId: 'archive-recording' })).toBe(false)
    expect(isDevToneEntry({ ...tone, trackId: `archive-sha256:${'a'.repeat(64)}` })).toBe(false)
    expect(isDevToneEntry(undefined)).toBe(false)
  })

  it('keeps duplicate visible playback statuses to one live region', () => {
    const markup = renderToStaticMarkup(<PlaybackProvider><PlaybackStatus /><ExpandedContent close={() => {}} liveStatus={false} /></PlaybackProvider>)
    expect(markup.match(/Initializing player/g)).toHaveLength(2)
    expect(markup.match(/role="status"/g)).toHaveLength(2)
    const modal = renderToStaticMarkup(<PlaybackProvider><PlaybackStatus live={false} /><ExpandedContent close={() => {}} /></PlaybackProvider>)
    expect(modal.match(/Initializing player/g)).toHaveLength(2)
    expect(modal.match(/role="status"/g)).toHaveLength(2)
  })

  it('scopes compact truncation to the dock and gives standalone errors a background', () => {
    const sheet = new ServerStyleSheet()
    try {
      renderToStaticMarkup(sheet.collectStyles(<><Dock><DockInner><Metadata><strong>Long title</strong></Metadata><Status>Loading</Status></DockInner></Dock><Panel>Panel</Panel><Status $standalone>Player unavailable</Status></>))
      const css = sheet.getStyleTags()
      expect(css).toContain('text-overflow:ellipsis')
      expect(css).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\) auto auto/)
      expect(css).toMatch(/background:\s*var\(--player-paper,\s*#f7f1df\)/)
      expect(css).toMatch(/100dvh\s*-\s*var\(--playback-dock-height,\s*0px\)/)
      expect(css).toContain('env(safe-area-inset-top)')
      expect(css).toContain('overflow:auto')
    } finally {
      sheet.seal()
    }
  })
})