'use client'

import { useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import type { ArchiveItemRecording, ArchiveItemTrack } from '@/lib/archive/item-service'
import { beginArchivePlaybackAction, cancelArchivePlaybackAction, eligibleArchiveEntries, finishArchivePlaybackAction } from '@/lib/player/archive-queue'
import { usePlaybackController, usePlaybackRuntimeStatus } from './PlaybackProvider'

const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;

  button {
    min-height: 44px;
    min-width: 44px;
    border: 1px solid #075054;
    border-radius: 3px;
    padding: 4px 10px;
    background: transparent;
    color: #075054;
    cursor: pointer;
  }
  button:first-child:not([aria-label*='Play all']) { border-radius: 50%; font-size: 1rem; }
  button:disabled { opacity: 0.55; cursor: default; }
  span { color: #34382d; font-size: 0.75rem; }
`

export default function ArchivePlaybackActions({ recording, tracks, all = false }: {
  recording: ArchiveItemRecording
  tracks: ArchiveItemTrack[]
  all?: boolean
}) {
  const controller = usePlaybackController()
  const runtime = usePlaybackRuntimeStatus()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const abort = useRef<AbortController | null>(null)
  const playbackIntent = useRef<{ request: AbortController; version: number } | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    const requestRef = abort
    const intentRef = playbackIntent
    mounted.current = true
    return () => {
      mounted.current = false
      cancelArchivePlaybackAction(controller, requestRef.current, intentRef.current)
    }
  }, [controller])

  const run = async (action: 'play' | 'queue') => {
    if (pending || runtime !== 'ready') return
    const request = new AbortController()
    const intent = beginArchivePlaybackAction(controller, request, () => playbackIntent.current)
    abort.current = request
    setPending(true)
    setMessage('Preparing queue')
    try {
      const { entries, excluded, truncated } = await eligibleArchiveEntries(recording, tracks, request.signal)
      if (request.signal.aborted || !controller.isCurrentIntent(intent)) {
        if (mounted.current) setMessage('')
        return
      }
      if (!entries.length) {
        setMessage('No tracks with a usable identity')
        return
      }
      if (action === 'queue') {
        controller.add(entries)
        setMessage(truncated ? 'Added first 500 tracks' : excluded ? 'Added tracks; some had no identity' : 'Added to queue')
      } else {
        controller.replace(entries)
        const play = controller.play()
        playbackIntent.current = { request, version: controller.currentIntent() }
        await play
        if (request.signal.aborted) return
        const skipped = all && (excluded > 0 || truncated)
        setMessage(controller.getSnapshot().status === 'playing'
          ? skipped ? 'Some tracks were omitted (limit 500)' : ''
          : 'Playback did not start. Press Play in the player to retry, or use the Archive item link.')
      }
    } catch {
      if (mounted.current && !request.signal.aborted) setMessage('Unable to prepare playback. Please retry.')
    } finally {
      if (mounted.current) {
        setPending(false)
        if (request.signal.aborted) setMessage('')
      }
      finishArchivePlaybackAction(controller, request)
      if (abort.current === request) abort.current = null
      if (playbackIntent.current?.request === request) playbackIntent.current = null
    }
  }

  const title = tracks[0]?.title ?? 'track'
  return <Actions>
    <button type='button' disabled={pending || runtime !== 'ready' || !tracks.some(track => track.id)} onClick={() => { void run('play') }} aria-label={all ? 'Play all tracks' : `Play ${title}`}>
      {all ? 'Play All' : '▶'}
    </button>
    {!all && <button type='button' disabled={pending || runtime !== 'ready' || !tracks[0]?.id} onClick={() => { void run('queue') }} aria-label={`Add ${title} to queue`}>＋</button>}
    {pending && <button type='button' onClick={() => {
      cancelArchivePlaybackAction(controller, abort.current, playbackIntent.current)
    }}>Cancel</button>}
    <span role='status' aria-live='polite'>{message}</span>
  </Actions>
}