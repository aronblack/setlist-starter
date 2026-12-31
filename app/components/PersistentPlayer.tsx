'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { PlaybackQueueEntry, PlaybackState } from '@/lib/player/types'
import { isDevToneEntry } from '@/lib/player/dev-tones'
import { isArchiveEntry } from '@/lib/player/archive-source'
import { usePlaybackController, usePlaybackRuntimeStatus, usePlaybackSelector } from './PlaybackProvider'
import { Controls, Dock, DockInner, GlobalSpace, Heading, IconButton, Metadata, Panel, PanelContent, Progress, Queue, QueueRow, Sheet, Status, Volume } from './persistent-player.styles'
import { getServerPlayerArtworkSnapshot, refreshPlayerArtworkSnapshot, subscribePlayerArtwork } from '@/lib/builder/player-artwork'
import AlbumCover from './AlbumCover'

const selectQueue = (state: PlaybackState) => state.queue
const selectActive = (state: PlaybackState) => state.activeEntryId
const selectStatus = (state: PlaybackState) => state.status
const selectPosition = (state: PlaybackState) => state.positionSeconds
const selectDuration = (state: PlaybackState) => state.durationSeconds
const selectVolume = (state: PlaybackState) => state.volume
const selectMuted = (state: PlaybackState) => state.muted
const selectError = (state: PlaybackState) => state.error

function subscribeMobile(listener: () => void) {
  const media = window.matchMedia('(max-width: 767px)')
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

function getMobile() { return window.matchMedia('(max-width: 767px)').matches }
function getServerMobile() { return false }

function getPlayerArtwork() { return refreshPlayerArtworkSnapshot(window.localStorage) }

function formatTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const remainder = String(whole % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`
}

function spokenTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const remainder = whole % 60
  return [hours ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : '', minutes ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : '', `${remainder} ${remainder === 1 ? 'second' : 'seconds'}`].filter(Boolean).join(' ')
}

export function queueEntryLabel(entry: PlaybackQueueEntry, index: number, total: number) {
  return [entry.title, `position ${index + 1} of ${total}`, entry.date, entry.venue].filter(Boolean).join(', ')
}

function Transport() {
  const controller = usePlaybackController()
  const status = usePlaybackSelector(selectStatus)
  const active = usePlaybackSelector(selectActive)
  const queue = usePlaybackSelector(selectQueue)
  const runtime = usePlaybackRuntimeStatus()
  const playing = status === 'playing' || status === 'buffering' || status === 'loading'
  const index = queue.findIndex(entry => entry.entryId === active)
  const disabled = runtime !== 'ready' || !active
  const entry = status === 'ended' ? queue[0] : queue[index]
  const playable = isArchiveEntry(entry) || (process.env.NODE_ENV === 'development' && isDevToneEntry(entry))
  return (
    <Controls>
      <IconButton type="button" title="Previous track" aria-label="Previous track" disabled={disabled} onClick={() => { void controller.previous().catch(() => {}) }}><TransportIcon name='previous' /></IconButton>
      <IconButton $primary type="button" title={playing ? 'Pause' : 'Play'} aria-label={playing ? 'Pause' : status === 'ended' ? 'Replay queue' : 'Play'} disabled={disabled || (!playing && !playable)} onClick={() => playing ? controller.pause() : void controller.play().catch(() => {})}><TransportIcon name={playing ? 'pause' : 'play'} /></IconButton>
      <IconButton type="button" title="Next track" aria-label="Next track" disabled={disabled} onClick={() => { void controller.next().catch(() => {}) }}><TransportIcon name='next' /></IconButton>
    </Controls>
  )
}

function Timeline() {
  const controller = usePlaybackController()
  const position = usePlaybackSelector(selectPosition)
  const duration = usePlaybackSelector(selectDuration)
  const active = usePlaybackSelector(selectActive)
  const runtime = usePlaybackRuntimeStatus()
  const known = duration !== null && Number.isFinite(duration) && duration > 0
  return (
    <Progress>
      <span>{formatTime(position)}</span>
      <input type="range" aria-label="Seek position" aria-valuetext={known ? `${spokenTime(Math.min(position, duration))} of ${spokenTime(duration)}` : 'Duration unavailable'} min="0" max={known ? duration : 1} step="0.1" value={known ? Math.min(position, duration) : 0} disabled={!known || !active || runtime !== 'ready'} onChange={event => controller.seek(Number(event.currentTarget.value))} />
      <span>{known ? formatTime(duration) : '--:--'}</span>
    </Progress>
  )
}

function VolumeControl() {
  const controller = usePlaybackController()
  const volume = usePlaybackSelector(selectVolume)
  const muted = usePlaybackSelector(selectMuted)
  const runtime = usePlaybackRuntimeStatus()
  return (
    <Volume>
      <IconButton type="button" title={muted ? 'Unmute' : 'Mute'} aria-label={muted ? 'Unmute' : 'Mute'} disabled={runtime !== 'ready'} onClick={() => controller.setMuted(!muted)}><svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>{muted ? <><path d='M11 5l-5 4H3v6h3l5 4z'/><path d='M16 9l5 6M21 9l-5 6'/></> : <><path d='M11 5l-5 4H3v6h3l5 4z'/><path d='M15 9a4 4 0 010 6M18 6a8 8 0 010 12'/></>}</svg></IconButton>
      <input type="range" aria-label="Playback volume" aria-valuetext={`${Math.round(volume * 100)} percent${muted ? ', muted' : ''}`} min="0" max="1" step="0.01" value={volume} disabled={runtime !== 'ready'} onChange={event => controller.setVolume(Number(event.currentTarget.value))} />
    </Volume>
  )
}

function NowPlaying() {
  const queue = usePlaybackSelector(selectQueue)
  const active = usePlaybackSelector(selectActive)
  const entry = queue.find(item => item.entryId === active)
  const artwork = useSyncExternalStore(subscribePlayerArtwork, getPlayerArtwork, getServerPlayerArtworkSnapshot)
  return <Metadata>
    {entry && <AlbumCover className='player-thumbnail' title={entry.title} artwork={artwork} label={`${entry.title} setlist artwork`} />}
    <strong>{entry?.title ?? 'Queue is empty'}</strong>
    {entry && (entry.date || entry.venue) && <span>{[entry.date, entry.venue].filter(Boolean).join(' · ')}</span>}
  </Metadata>
}

export function PlaybackStatus({ live = true }: { live?: boolean }) {
  const status = usePlaybackSelector(selectStatus)
  const error = usePlaybackSelector(selectError)
  const queue = usePlaybackSelector(selectQueue)
  const active = usePlaybackSelector(selectActive)
  const runtime = usePlaybackRuntimeStatus()
  const entry = queue.find(item => item.entryId === active)
  const unavailable = active && !isArchiveEntry(entry) && (process.env.NODE_ENV !== 'development' || !isDevToneEntry(entry))
  const label = runtime === 'initializing' ? 'Initializing player' : runtime === 'error' ? 'Player unavailable' : unavailable && status !== 'ended' ? 'Playback unavailable' : status === 'error' && error ? error : ({ idle: 'Queue is empty', loading: 'Loading', buffering: 'Buffering', playing: 'Playing', paused: 'Paused', ended: 'Queue ended', error: 'Playback unavailable' })[status]
  return <Status role={live ? 'status' : undefined} aria-live={live ? 'polite' : undefined}>{label}</Status>
}

function TransportIcon({ name }: { name: 'previous' | 'play' | 'pause' | 'next' | 'up' | 'down' | 'remove' | 'close' | 'open' }) {
  const paths = {
    previous: <path d='M6 5v14M18 6l-9 6 9 6z' />,
    play: <path d='M8 5l11 7-11 7z' />,
    pause: <path d='M7 5h4v14H7zm6 0h4v14h-4z' />,
    next: <path d='M18 5v14M6 6l9 6-9 6z' />,
    up: <path d='M12 18V6m-6 6 6-6 6 6' />,
    down: <path d='M12 6v12m-6-6 6 6 6-6' />,
    remove: <path d='M6 6l12 12M18 6L6 18' />,
    close: <path d='M6 14l6-6 6 6' />,
    open: <path d='M6 10l6 6 6-6' />
  }
  return <svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>{paths[name]}</svg>
}

export function ExpandedContent({ close, liveStatus = true }: { close: () => void, liveStatus?: boolean }) {
  const controller = usePlaybackController()
  const queue = usePlaybackSelector(selectQueue)
  const active = usePlaybackSelector(selectActive)
  const runtime = usePlaybackRuntimeStatus()
  const rows = useRef(new Map<string, HTMLLIElement>())
  const closeRef = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<{ entryId: string | null, control: string } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const playerArtwork = useSyncExternalStore(subscribePlayerArtwork, getPlayerArtwork, getServerPlayerArtworkSnapshot)
  useLayoutEffect(() => {
    const pending = pendingFocus.current
    if (!pending) return
    pendingFocus.current = null
    const row = pending.entryId ? rows.current.get(pending.entryId) : null
    const preferred = row?.querySelector<HTMLButtonElement>(`[data-control="${pending.control}"]:not(:disabled)`)
    const fallback = row?.querySelector<HTMLButtonElement>('[data-control="select"]:not(:disabled)')
    const target = preferred ?? fallback ?? closeRef.current
    target?.focus()
  }, [queue])
  const move = (index: number, direction: -1 | 1) => {
    const ids = queue.map(entry => entry.entryId)
    const target = index + direction
    if (target < 0 || target >= ids.length) return
    const previous = ids[index]
    ids[index] = ids[target]
    ids[target] = previous
    pendingFocus.current = { entryId: previous, control: direction === -1 ? 'up' : 'down' }
    controller.reorder(ids)
    setAnnouncement(`${queue[index].title} moved to position ${target + 1} of ${queue.length}.`)
  }
  const remove = (index: number) => {
    const entry = queue[index]
    pendingFocus.current = { entryId: queue[index + 1]?.entryId ?? queue[index - 1]?.entryId ?? null, control: 'select' }
    controller.remove(entry.entryId)
    setAnnouncement(`${entry.title} removed from position ${index + 1}. ${queue.length - 1} remaining.`)
  }
  return (
    <PanelContent>
      <Heading><div><span>NOW PLAYING</span><h2 id="player-heading">The listening room</h2></div><IconButton ref={closeRef} type="button" aria-label="Close player" title="Close player" onClick={close}><TransportIcon name='remove' /></IconButton></Heading>
      <AlbumCover className='expanded-player-artwork' title={queue.find(entry => entry.entryId === active)?.title ?? 'Listening Room'} artwork={playerArtwork} />
      <NowPlaying />
      <PlaybackStatus live={liveStatus} />
      <Timeline />
      <Transport />
      <VolumeControl />
      {process.env.NODE_ENV === 'development' && isDevToneEntry(queue.find(entry => entry.entryId === active)) &&
        <button type="button" disabled={runtime !== 'ready'} onClick={() => { void controller.restart().catch(() => {}) }}>Restart track</button>}
      <h3>Queue <span>({queue.length})</span></h3>
      <span className="queue-announcement" role="status" aria-live="polite" aria-atomic="true">{announcement}</span>
      {queue.length === 0 ? <p>Your queue is empty.</p> : <Queue aria-label="Playback queue">{queue.map((entry, index) => (
        <QueueRow key={entry.entryId} ref={node => { if (node) rows.current.set(entry.entryId, node)
          else rows.current.delete(entry.entryId) }} $active={entry.entryId === active}>
          <button data-control="select" type="button" aria-label={`Select ${queueEntryLabel(entry, index, queue.length)}`} aria-current={entry.entryId === active ? 'true' : undefined} disabled={runtime !== 'ready'} onClick={() => controller.select(entry.entryId)}><strong>{entry.title}</strong>{(entry.date || entry.venue) && <small>{[entry.date, entry.venue].filter(Boolean).join(' | ')}</small>}</button>
          <IconButton data-control="up" type="button" title="Move up" aria-label={`Move ${queueEntryLabel(entry, index, queue.length)} up`} disabled={index === 0 || runtime !== 'ready'} onClick={() => move(index, -1)}><TransportIcon name='up' /></IconButton>
          <IconButton data-control="down" type="button" title="Move down" aria-label={`Move ${queueEntryLabel(entry, index, queue.length)} down`} disabled={index === queue.length - 1 || runtime !== 'ready'} onClick={() => move(index, 1)}><TransportIcon name='down' /></IconButton>
          <IconButton type="button" title="Remove" aria-label={`Remove ${queueEntryLabel(entry, index, queue.length)}`} disabled={runtime !== 'ready'} onClick={() => remove(index)}><TransportIcon name='remove' /></IconButton>
        </QueueRow>
      ))}</Queue>}
    </PanelContent>
  )
}

export function Landscape() {
  const queue = usePlaybackSelector(selectQueue)
  const active = usePlaybackSelector(selectActive)
  const runtime = usePlaybackRuntimeStatus()
  const mobile = useSyncExternalStore(subscribeMobile, getMobile, getServerMobile)
  const [expanded, setExpanded] = useState(false)
  const dockRef = useRef<HTMLElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const openerRef = useRef<HTMLButtonElement>(null)
  const visible = queue.length > 0 || active !== null
  const close = useCallback(() => {
    setExpanded(false)
    requestAnimationFrame(() => {
      const target = openerRef.current ?? document.querySelector<HTMLElement>('main a[href], main button:not(:disabled), nav a[href]') ?? document.querySelector<HTMLElement>('main')
      if (target && !target.matches('a[href], button, input, select, textarea, [tabindex]')) target.setAttribute('tabindex', '-1')
      target?.focus()
    })
  }, [])

  useEffect(() => {
    const dock = dockRef.current
    if (!dock) return
    const update = () => document.documentElement.style.setProperty('--playback-dock-height', `${dock.getBoundingClientRect().height}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(dock)
    return () => { observer.disconnect(); document.documentElement.style.removeProperty('--playback-dock-height') }
  }, [visible])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!expanded || !mobile || !dialog) return
    dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [expanded, mobile])

  useEffect(() => {
    if (!expanded || mobile) return
    if (document.activeElement === openerRef.current || document.activeElement === document.body) panelRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const target = event.target
      if (target instanceof Node && (panelRef.current?.contains(target) || dockRef.current?.contains(target))) {
        event.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [expanded, mobile, close])

  return (
    <>
      <GlobalSpace />
      {runtime === 'error' && !visible && <Status $standalone role="status">Player unavailable</Status>}
      {expanded && (mobile ? <Sheet ref={dialogRef} aria-labelledby="player-heading" onCancel={event => { event.preventDefault(); close() }}><ExpandedContent close={close} /></Sheet> : <Panel ref={panelRef} aria-labelledby="player-heading"><ExpandedContent close={close} liveStatus={!visible} /></Panel>)}
      {visible && <Dock ref={dockRef} aria-label="Playback controls"><DockInner><NowPlaying /><PlaybackStatus live={!expanded || !mobile} /><Transport /><Timeline /><VolumeControl /><IconButton ref={openerRef} type="button" title={expanded ? 'Close player' : 'Open player'} aria-label={expanded ? 'Close player' : 'Open player'} aria-expanded={expanded} onClick={() => expanded ? close() : setExpanded(true)}><TransportIcon name={expanded ? 'close' : 'open'} /></IconButton></DockInner></Dock>}
    </>
  )
}

export default function PersistentPlayer() {
  const queue = usePlaybackSelector(selectQueue)
  const active = usePlaybackSelector(selectActive)
  const runtime = usePlaybackRuntimeStatus()
  const mobile = useSyncExternalStore(subscribeMobile, getMobile, getServerMobile)
  const [expanded, setExpanded] = useState(false)
  const dockRef = useRef<HTMLElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const openerRef = useRef<HTMLButtonElement>(null)
  const visible = queue.length > 0 || active !== null
  const close = useCallback(() => {
    setExpanded(false)
    requestAnimationFrame(() => {
      const target = openerRef.current ?? document.querySelector<HTMLElement>('main a[href], main button:not(:disabled), nav a[href]') ?? document.querySelector<HTMLElement>('main')
      if (target && !target.matches('a[href], button, input, select, textarea, [tabindex]')) target.setAttribute('tabindex', '-1')
      target?.focus()
    })
  }, [])

  useEffect(() => {
    const dock = dockRef.current
    if (!dock) return
    const update = () => document.documentElement.style.setProperty('--playback-dock-height', `${dock.getBoundingClientRect().height}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(dock)
    return () => { observer.disconnect(); document.documentElement.style.removeProperty('--playback-dock-height') }
  }, [visible])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!expanded || !mobile || !dialog) return
    dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [expanded, mobile])

  useEffect(() => {
    if (!expanded || mobile) return
    if (document.activeElement === openerRef.current || document.activeElement === document.body) panelRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const target = event.target
      if (target instanceof Node && (panelRef.current?.contains(target) || dockRef.current?.contains(target))) {
        event.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [expanded, mobile, close])

  return (
    <>
      <GlobalSpace />
      {runtime === 'error' && !visible && <Status $standalone role="status">Player unavailable</Status>}
      {expanded && (mobile ? <Sheet ref={dialogRef} aria-labelledby="player-heading" onCancel={event => { event.preventDefault(); close() }}><ExpandedContent close={close} /></Sheet> : <Panel ref={panelRef} aria-labelledby="player-heading"><ExpandedContent close={close} liveStatus={!visible} /></Panel>)}
      {visible && <Dock ref={dockRef} aria-label="Playback controls"><DockInner><NowPlaying /><PlaybackStatus live={!expanded || !mobile} /><Transport /><Timeline /><VolumeControl /><IconButton ref={openerRef} type="button" title={expanded ? 'Close player' : 'Open player'} aria-label={expanded ? 'Close player' : 'Open player'} aria-expanded={expanded} onClick={() => expanded ? close() : setExpanded(true)}><TransportIcon name={expanded ? 'close' : 'open'} /></IconButton></DockInner></Dock>}
    </>
  )
}