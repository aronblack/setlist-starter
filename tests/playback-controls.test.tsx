import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PlaybackState } from '../lib/player/types'
import { DEFAULT_PLAYBACK_STATE } from '../lib/player/types'
import { createDevToneQueue } from '../lib/player/dev-tones'

const store = vi.hoisted(() => ({ state: null as PlaybackState | null }))

vi.mock('../app/components/PlaybackProvider', () => ({
  usePlaybackController: () => ({}),
  usePlaybackRuntimeStatus: () => 'ready',
  usePlaybackSelector: <T,>(selector: (state: PlaybackState) => T) => selector(store.state!)
}))

import { ExpandedContent } from '../app/components/PersistentPlayer'

afterEach(() => vi.unstubAllEnvs())

describe('playback control visibility', () => {
  it('allows an Archive playback attempt without claiming it is authorized', () => {
    const archive = { ...createDevToneQueue()[0], recordingId: 'archive-recording', trackId: `archive-sha256:${'a'.repeat(64)}` }
    store.state = { ...DEFAULT_PLAYBACK_STATE, queue: [archive], activeEntryId: archive.entryId, status: 'paused' }
    for (const mode of ['development', 'production']) {
      vi.stubEnv('NODE_ENV', mode)
      const markup = renderToStaticMarkup(<ExpandedContent close={() => {}} />)
      expect(markup).toContain('aria-label="Play"')
      expect(markup).not.toContain('aria-label="Play" disabled=""')
      expect(markup).not.toContain('Restart track')
      expect(markup).toContain('aria-label="Next track"')
      expect(markup).toContain('aria-label="Previous track"')
      expect(markup).toContain('Paused')
    }
  })

  it('shows playback controls for synthetic tones only in development', () => {
    const tone = createDevToneQueue()[0]
    store.state = { ...DEFAULT_PLAYBACK_STATE, queue: [tone], activeEntryId: tone.entryId, status: 'paused' }
    vi.stubEnv('NODE_ENV', 'development')
    const development = renderToStaticMarkup(<ExpandedContent close={() => {}} />)
    expect(development).toContain('aria-label="Play"')
    expect(development).toContain('Restart track')
    vi.stubEnv('NODE_ENV', 'production')
    const production = renderToStaticMarkup(<ExpandedContent close={() => {}} />)
    expect(production).toContain('aria-label="Play" disabled=""')
    expect(production).not.toContain('Restart track')
  })

  it('keeps previous and next available for a first tone and mixed queues, and replays from the first tone', () => {
    vi.stubEnv('NODE_ENV', 'development')
    const tone = createDevToneQueue()[0]
    const archive = { ...tone, entryId: 'archive', recordingId: 'archive-recording', trackId: 'archive-track' }
    const duplicate = { ...tone, entryId: 'duplicate' }
    for (const activeEntryId of [tone.entryId, archive.entryId, duplicate.entryId]) {
      store.state = { ...DEFAULT_PLAYBACK_STATE, queue: [tone, archive, duplicate], activeEntryId, status: 'paused' }
      const markup = renderToStaticMarkup(<ExpandedContent close={() => {}} />)
      expect(markup).toContain('aria-label="Previous track"')
      expect(markup).toContain('aria-label="Next track"')
      expect(markup).not.toContain('aria-label="Previous track" disabled=""')
      expect(markup).not.toContain('aria-label="Next track" disabled=""')
    }
    store.state = { ...DEFAULT_PLAYBACK_STATE, queue: [tone, archive], activeEntryId: archive.entryId, status: 'ended' }
    const markup = renderToStaticMarkup(<ExpandedContent close={() => {}} />)
    expect(markup).toContain('aria-label="Replay queue"')
    expect(markup).not.toContain('aria-label="Replay queue" disabled=""')
  })
})