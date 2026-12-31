'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { usePlaybackController, usePlaybackRuntimeStatus } from '@/app/components/PlaybackProvider'
import { DRAFT_CHANGED_EVENT, DRAFT_KEY, DRAFT_READ_ONLY_MESSAGE, DRAFT_SAVE_ERROR_MESSAGE, duplicateItem, durationSummary, emptyDraft, formatDuration, LEGACY_ITEMS_KEY, loadDraft, moveItem, positionFeedback, queueFromDraft, readSynchronizedDraft, removalFeedback, removeItem, SECTIONS, updateSynchronizedDraft, withSynchronizedDraft } from '@/lib/builder/draft'
import type { Draft, DraftItem, Section } from '@/lib/builder/draft'
import { createDevToneQueue } from '@/lib/player/dev-tones'
import { Actions, Button, DraftHeader, Empty, Heading, Item, ItemActions, ItemInfo, Label, Notice, SectionBlock, SectionHeader, Shell, Summary, TitleInput } from './studio.styles'

function makeId() {
  return crypto.randomUUID()
}

export default function StudioPage() {
  const controller = usePlaybackController()
  const runtime = usePlaybackRuntimeStatus()
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [ready, setReady] = useState(false)
  const [message, setMessage] = useState('Loading local draft')
  const [blocked, setBlocked] = useState(false)
  const [pendingWrites, setPendingWrites] = useState(0)
  const [loadingQueue, setLoadingQueue] = useState(false)
  const [title, setTitle] = useState('My Setlist')
  const [focusTarget, setFocusTarget] = useState<string | null>(null)
  const draftRef = useRef(draft)
  const titleRef = useRef<HTMLInputElement>(null)
  const titleRevision = useRef(0)
  const pendingTitles = useRef(0)
  const pendingWritesRef = useRef(0)
  const loadingQueueRef = useRef(false)
  const rowRefs = useRef(new Map<string, HTMLLIElement>())
  const focusHandled = useRef(false)
  const origin = useRef({})
  const dragging = useRef<string | null>(null)
  const lifetime = useRef<AbortController | null>(null)

  useEffect(() => {
    let active = true
    const mounted = new AbortController()
    const lifetimeRef = lifetime
    lifetimeRef.current = mounted
    const read = async () => {
      try {
        const locks = navigator.locks ?? null
        const loaded = await readSynchronizedDraft(window.localStorage, locks, makeId)
        if (!active) return
        draftRef.current = loaded.draft
        setDraft(loaded.draft)
        if (document.activeElement !== titleRef.current) setTitle(loaded.draft.title)
        setBlocked(!locks)
        setMessage(!locks ? DRAFT_READ_ONLY_MESSAGE : loaded.migrated ? 'Legacy draft preserved. Re-add tracks from recordings to load them into the player.' : 'Saved on this device')
      } catch {
        if (!active) return
        setBlocked(true)
        setMessage('Draft could not be opened. Existing data has not been changed; allow site storage, check available space, or recover the original draft.')
      }
      if (active) setReady(true)
    }
    void read()
    const onStorage = (event: StorageEvent) => {
      if (event.key === DRAFT_KEY || event.key === null) void read()
    }
    const onDraftChanged = (event: Event) => {
      if ((event as CustomEvent).detail !== origin.current) void read()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(DRAFT_CHANGED_EVENT, onDraftChanged)
    return () => {
      active = false
      mounted.abort()
      if (lifetimeRef.current === mounted) lifetimeRef.current = null
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(DRAFT_CHANGED_EVENT, onDraftChanged)
    }
  }, [])

  useEffect(() => {
    if (!focusTarget || focusHandled.current) return
    if (focusTarget === 'title') titleRef.current?.focus()
    else (rowRefs.current.get(focusTarget)?.querySelector('select') ?? titleRef.current)?.focus()
    focusHandled.current = true
  }, [draft, focusTarget])

  const update = async (change: (current: Draft) => Draft, feedback?: (next: Draft) => { message: string; focus: string }) => {
    if (!ready || blocked || loadingQueueRef.current) return false
    pendingWritesRef.current += 1
    setPendingWrites(pendingWritesRef.current)
    try {
      const next = await updateSynchronizedDraft(window.localStorage, navigator.locks ?? null, makeId, change)
      draftRef.current = next
      setDraft(next)
      const result = feedback?.(next)
      if (result) {
        focusHandled.current = false
        setFocusTarget(result.focus)
      }
      setMessage(result?.message ?? 'Saved on this device')
      window.dispatchEvent(new CustomEvent(DRAFT_CHANGED_EVENT, { detail: origin.current }))
      return true
    } catch {
      setMessage(DRAFT_SAVE_ERROR_MESSAGE)
      return false
    } finally {
      pendingWritesRef.current -= 1
      setPendingWrites(pendingWritesRef.current)
    }
  }

  const move = (item: DraftItem, direction: -1 | 1) => {
    void update(current => {
      const target = current.items.find(entry => entry.id === item.id)
      if (!target) return current
      const sectionItems = current.items.filter(entry => entry.section === target.section)
      const index = sectionItems.findIndex(entry => entry.id === item.id)
      if (index + direction < 0 || index + direction >= sectionItems.length) return current
      const before = direction === -1 ? sectionItems[index - 1].id : sectionItems[index + 2]?.id
      return moveItem(current, item.id, target.section, before)
    }, next => positionFeedback(next, item.id))
  }

  const loadQueue = async () => {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || blocked || pendingWritesRef.current || loadingQueueRef.current) return
    const intent = controller.beginIntent()
    loadingQueueRef.current = true
    setLoadingQueue(true)
    try {
      const result = await withSynchronizedDraft(window.localStorage, navigator.locks ?? null, makeId, latest => {
        const queue = queueFromDraft(latest)
        const loaded = queue.length > 0 && controller.replaceIfCurrentIntent(intent, queue, signal)
        return { latest, count: queue.length, loaded }
      })
      if (signal.aborted) return
      draftRef.current = result.latest
      setDraft(result.latest)
      if (document.activeElement !== titleRef.current) setTitle(result.latest.title)
      if (!result.count) setMessage('No identified tracks to load. Legacy entries must be re-added from a recording.')
      else if (!result.loaded) setMessage('Player activity changed while loading. The player queue was not changed; try again.')
      else {
        const skipped = result.latest.items.length - result.count
        setMessage(`Loaded ${result.count} ${result.count === 1 ? 'track' : 'tracks'} into the player${skipped ? `; ${skipped} legacy entries excluded` : ''}. Playback authorization remains unchanged.`)
      }
    } catch {
      if (!signal.aborted) setMessage('The player queue could not be loaded. Allow site storage and use a browser that supports Web Locks over HTTPS.')
    } finally {
      loadingQueueRef.current = false
      if (!signal.aborted) setLoadingQueue(false)
    }
  }

  const addTones = () => {
    update(current => ({
      ...current,
      items: [...current.items, ...createDevToneQueue().map(entry => ({
        id: makeId(),
        section: 'Set One' as const,
        title: entry.title,
        segue: false,
        identity: {
          recordingId: entry.recordingId,
          trackId: entry.trackId,
          title: entry.title,
          date: entry.date,
          venue: entry.venue,
          durationSeconds: entry.durationSeconds,
          sourceType: entry.sourceType
        },
        legacy: false
      }))]
    }))
  }

  const importLegacyQueue = () => {
    try {
      const saved = window.localStorage.getItem('gd:builder:queue')
      if (!saved) {
        setMessage('No legacy playlist found.')
        return
      }
      const { draft: legacy } = loadDraft({
        getItem: key => key === LEGACY_ITEMS_KEY ? saved : null,
        setItem: () => {}
      }, makeId)
      if (!legacy.items.length) {
        setMessage('No legacy playlist tracks found.')
        return
      }
      update(current => ({ ...current, items: [...current.items, ...legacy.items] }))
    } catch {
      setMessage('The legacy playlist could not be imported. Its original data remains unchanged.')
    }
  }

  return (
    <Shell>
      <DraftHeader>
        <div>
          <Label>THE SETLIST STUDIO / LOCAL DRAFT</Label>
          <Heading>Make your own show.</Heading>
          <p>Gather performances from the Archive and arrange them your way.</p>
        </div>
        <div className='studio-artwork' aria-label='Setlist artwork placeholder' role='img'><span>YOUR<br />SHOW</span></div>
        <Link href='/explore'>Explore recordings <span aria-hidden='true'>→</span></Link>
      </DraftHeader>

      <Summary>
        <div>
          <label htmlFor='setlist-title'>SETLIST NAME</label>
          <TitleInput ref={titleRef} id='setlist-title' value={title} maxLength={500} disabled={!ready || blocked || loadingQueue} onChange={event => {
            const value = event.target.value
            const revision = ++titleRevision.current
            pendingTitles.current += 1
            setTitle(value)
            void update(current => ({ ...current, title: value })).then(saved => {
              pendingTitles.current -= 1
              if (!saved && revision === titleRevision.current) setTitle(draftRef.current.title)
              else if (pendingTitles.current === 0 && document.activeElement !== titleRef.current) setTitle(draftRef.current.title)
            })
          }} onBlur={() => { if (pendingTitles.current === 0) setTitle(draftRef.current.title) }} />
        </div>
        <div><Label>TRACKS</Label><strong>{draft.items.length}</strong></div>
        <div><Label>TOTAL TIME</Label><strong>{durationSummary(draft.items)}</strong></div>
        <Button type='button' onClick={() => void loadQueue()} disabled={!ready || blocked || loadingQueue || pendingWrites > 0 || runtime !== 'ready' || !draft.items.length}>Load into player</Button>
      </Summary>
      <Notice role='status' aria-live='polite' className='save-status'>{message}</Notice>
      <Notice>Playback availability depends on the source track and current Archive access. Use the player controls to check actual playback.</Notice>
      <Notice>Use the player in one tab at a time. Player changes in another tab can overwrite the saved player queue; your draft remains separate.</Notice>

      {SECTIONS.map((section, sectionIndex) => {
        const entries = draft.items.filter(item => item.section === section)
        return (
          <SectionBlock key={section} onDragOver={event => event.preventDefault()} onDrop={event => {
            event.preventDefault()
            const id = dragging.current
            dragging.current = null
            if (id) update(current => moveItem(current, id, section))
          }}>
            <SectionHeader>
              <div><Label>PART {String(sectionIndex + 1).padStart(2, '0')}</Label><h2>{section}</h2></div>
              <span>{entries.length} {entries.length === 1 ? 'track' : 'tracks'} / {durationSummary(entries)}</span>
            </SectionHeader>
            {entries.length === 0 ? <Empty>Drop tracks here for {section === 'Set One' ? 'Set One' : section}</Empty> : (
              <ol>
                {entries.map((item, index) => (
                  <Item key={item.id} ref={element => { if (element) rowRefs.current.set(item.id, element); else rowRefs.current.delete(item.id) }} draggable={!blocked && !loadingQueue} onDragStart={() => { dragging.current = item.id }} onDragEnd={() => { dragging.current = null }} onDragOver={event => event.preventDefault()} onDrop={event => {
                    event.preventDefault()
                    event.stopPropagation()
                    const id = dragging.current
                    dragging.current = null
                    if (id) update(current => moveItem(current, id, section, item.id))
                  }}>
                    <span className='drag-handle' aria-label={`Drag ${item.title}`} title='Drag to reorder' aria-hidden='true'>⠿</span>
                    <ItemInfo>
                      <strong>{item.title}</strong>
                      <small>{item.legacy ? [item.legacyContext?.date, item.legacyContext?.venue, 'Legacy entry: re-add from recording to play'].filter(Boolean).join(' / ') : [item.identity?.date, item.identity?.venue, item.identity?.sourceType].filter(Boolean).join(' / ') || 'Recording details not listed'}{item.segue ? ' / Segue' : ''}</small>
                    </ItemInfo>
                    <span>{formatDuration(item.identity?.durationSeconds ?? null)}</span>
                    <ItemActions>
                      <details className='track-menu'><summary aria-label={`Actions for ${item.title}`}>•••</summary><div>
                        <button type='button' disabled={blocked || loadingQueue || index === 0} onClick={() => move(item, -1)}>Move up</button>
                        <button type='button' disabled={blocked || loadingQueue || index === entries.length - 1} onClick={() => move(item, 1)}>Move down</button>
                        <label><span>Move to section</span><select value={section} disabled={blocked || loadingQueue} onChange={event => { const destination = event.target.value as Section; void update(current => moveItem(current, item.id, destination), next => positionFeedback(next, item.id)) }}>{SECTIONS.map(option => <option key={option}>{option}</option>)}</select></label>
                        <button type='button' aria-pressed={item.segue} disabled={blocked || loadingQueue} onClick={() => update(current => ({ ...current, items: current.items.map(entry => entry.id === item.id ? { ...entry, segue: !entry.segue } : entry) }))}>{item.segue ? 'Remove segue' : 'Add segue'}</button>
                        <button type='button' disabled={blocked || loadingQueue} onClick={() => update(current => duplicateItem(current, item.id, makeId()))}>Duplicate</button>
                        <button type='button' className='remove-track' disabled={blocked || loadingQueue} onClick={() => {
                          let feedback = { message: 'Track is no longer in the draft.', focus: 'title' }
                          void update(current => {
                            feedback = removalFeedback(current, item.id)
                            return removeItem(current, item.id)
                          }, () => feedback)
                        }}>Remove</button>
                      </div></details>
                    </ItemActions>
                  </Item>
                ))}
              </ol>
            )}
          </SectionBlock>
        )
      })}
      <Actions>
        <Link href='/explore'>Find recordings</Link>
        <details className='studio-utilities'><summary>Utility tools</summary><div>
          <Button type='button' $secondary disabled={!ready || blocked || loadingQueue} onClick={importLegacyQueue}>Import legacy playlist</Button>
          {process.env.NODE_ENV === 'development' && <Button type='button' $secondary disabled={!ready || blocked || loadingQueue} onClick={addTones}>Add synthetic test tones</Button>}
        </div></details>
      </Actions>
    </Shell>
  )
}