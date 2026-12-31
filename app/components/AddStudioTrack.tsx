'use client'

import { useState } from 'react'
import styled from 'styled-components'
import { DRAFT_CHANGED_EVENT, DRAFT_READ_ONLY_MESSAGE, DRAFT_SAVE_ERROR_MESSAGE, readSynchronizedDraft, updateSynchronizedDraft } from '@/lib/builder/draft'
import type { ArchiveDraftTrack } from '@/lib/builder/archive-track'

const Button = styled.button`
  min-height: 44px;
  min-width: 44px;
  border: 1px solid #075054;
  border-radius: 3px;
  padding: 4px 10px;
  background: transparent;
  color: #075054;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 4px;
  &:focus-visible { outline: 3px solid #b85a38; outline-offset: 3px; }
`

export default function AddStudioTrack({ track, title }: { track: ArchiveDraftTrack; title: string }) {
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  const add = async () => {
    if (!track.identity) return
    const identity = track.identity
    setPending(true)
    try {
      const item = { id: crypto.randomUUID(), section: 'Set One' as const, title: identity.title, segue: false, identity, legacy: false }
      await updateSynchronizedDraft(window.localStorage, navigator.locks ?? null, () => crypto.randomUUID(), draft => ({ ...draft, items: [...draft.items, item] }))
      window.dispatchEvent(new Event(DRAFT_CHANGED_EVENT))
      const loaded = await readSynchronizedDraft(window.localStorage, navigator.locks ?? null, () => crypto.randomUUID())
      setMessage(`Added to ${loaded.draft.title}`)
    } catch {
      setMessage(navigator.locks ? DRAFT_SAVE_ERROR_MESSAGE : DRAFT_READ_ONLY_MESSAGE)
    } finally {
      setPending(false)
    }
  }

  const discIcon = <svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true' fill='none' stroke='currentColor' strokeWidth='2'><circle cx='10' cy='12' r='7'/><circle cx='10' cy='12' r='2'/><path d='M17 5v6M14 8h6'/></svg>
  return <div><Button type='button' onClick={add} disabled={pending || !track.identity} aria-label={`Add ${title} to setlist`} title={`Add ${title} to setlist`}>{discIcon}<span>Add to setlist</span></Button><span role='status' className='add-confirmation'>{track.error ?? message}</span></div>
}