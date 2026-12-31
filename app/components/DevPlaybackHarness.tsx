'use client'

import Link from 'next/link'
import { isDevToneEntry } from '@/lib/player/dev-tones'
import { usePlaybackController, usePlaybackRuntimeStatus, usePlaybackState } from './PlaybackProvider'

const DEMO_RECORDING_ID = 'dev-generated-tones'

const DEMO_ENTRIES = [
  { entryId: 'dev-tone-entry-c', recordingId: DEMO_RECORDING_ID, trackId: 'dev-tone-c', title: 'C tone', date: null, venue: 'Generated fixture', durationSeconds: 3, sourceType: 'Synthetic' },
  { entryId: 'dev-tone-entry-e', recordingId: DEMO_RECORDING_ID, trackId: 'dev-tone-e', title: 'E tone', date: null, venue: 'Generated fixture', durationSeconds: 3, sourceType: 'Synthetic' },
  { entryId: 'dev-tone-entry-g', recordingId: DEMO_RECORDING_ID, trackId: 'dev-tone-g', title: 'G tone', date: null, venue: 'Generated fixture', durationSeconds: 3, sourceType: 'Synthetic' }
]

export default function DevPlaybackHarness() {
  const controller = usePlaybackController()
  const runtime = usePlaybackRuntimeStatus()
  const state = usePlaybackState()
  const activeEntry = state.queue.find(entry => entry.entryId === state.activeEntryId)
  const duration = state.durationSeconds ?? activeEntry?.durationSeconds ?? 3
  const isPlaying = state.status === 'playing' || state.status === 'buffering' || state.status === 'loading'

  const moveEntry = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= state.queue.length) return
    const entryIds = state.queue.map(entry => entry.entryId)
    entryIds.splice(index, 2, entryIds[targetIndex], entryIds[index])
    controller.reorder(entryIds)
  }

  const play = () => {
    void controller.play().catch(() => {})
  }

  const advance = (direction: -1 | 1) => {
    void (direction === 1 ? controller.next() : controller.previous()).catch(() => {})
  }

  return (
    <aside style={{ margin: 16, width: 'min(420px, calc(100% - 32px))' }}>
      <details style={{ padding: 12, border: '1px solid #bcbca2', borderRadius: 6, background: '#f7f1df', color: '#34382d', boxShadow: '0 4px 20px #34382d22' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Development playback harness</summary>
        <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
          <div role="status" aria-live="polite">Status: {state.status}{state.error ? `: ${state.error}` : ''}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button type="button" onClick={() => controller.replace(DEMO_ENTRIES)} disabled={runtime !== 'ready'}>Load three tones</button>
            <button type="button" onClick={() => advance(-1)} disabled={runtime !== 'ready' || !state.activeEntryId}>Previous</button>
            {(isPlaying || isDevToneEntry(state.status === 'ended' ? state.queue[0] : activeEntry)) && <button type="button" onClick={isPlaying ? () => controller.pause() : play}>
              {isPlaying ? 'Pause' : 'Play'}
            </button>}
            <button type="button" onClick={() => advance(1)} disabled={runtime !== 'ready' || !state.activeEntryId}>Next</button>
            <button type="button" onClick={() => controller.setMuted(!state.muted)} disabled={runtime !== 'ready'}>{state.muted ? 'Unmute' : 'Mute'}</button>
          </div>
          <label>
            Seek
            <input
              aria-label="Seek position"
              type="range"
              min="0"
              max={Math.max(1, duration)}
              step="0.1"
              value={Math.min(state.positionSeconds, duration)}
              disabled={runtime !== 'ready' || !state.activeEntryId}
              onChange={event => controller.seek(Number(event.currentTarget.value))}
              style={{ display: 'block', width: '100%' }}
            />
          </label>
          <label>
            Volume
            <input
              aria-label="Playback volume"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={state.volume}
              disabled={runtime !== 'ready'}
              onChange={event => controller.setVolume(Number(event.currentTarget.value))}
              style={{ display: 'block', width: '100%' }}
            />
          </label>
          <ol style={{ margin: 0, paddingLeft: 24 }}>
            {state.queue.map((entry, index) => (
              <li key={entry.entryId} style={{ display: 'flex', alignItems: 'center', gap: 6, paddingBlock: 2 }}>
                <span style={{ flex: 1 }}>{entry.title}{entry.entryId === state.activeEntryId ? ' (active)' : ''}</span>
                <button type="button" aria-label={`Move ${entry.title} up`} onClick={() => moveEntry(index, -1)} disabled={index === 0}>Up</button>
                <button type="button" aria-label={`Move ${entry.title} down`} onClick={() => moveEntry(index, 1)} disabled={index === state.queue.length - 1}>Down</button>
              </li>
            ))}
          </ol>
          <div>Each generated tone advances automatically when it ends. Restored playback stays paused.</div>
          <nav aria-label="Playback navigation check" style={{ display: 'flex', gap: 12 }}>
            <Link href="/explore">Navigate away</Link>
            <Link href="/">Return to harness</Link>
          </nav>
        </div>
      </details>
    </aside>
  )
}