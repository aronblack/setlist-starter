'use client'

import { useSyncExternalStore } from 'react'
const KEY = 'gd:builder:queue'
const LEGACY_QUEUE_EVENT = 'gd:builder:queue-changed'

type Item = {
  identifier: string
  url: string
  title: string
  trackNum?: number | null
  date?: string
  venue?: string
  addedAt: number
}

const EMPTY_ITEMS: Item[] = []
let builderQueueRaw: string | null = null
let builderQueueSnapshot: Item[] = EMPTY_ITEMS

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseBuilderQueue(value: unknown): Item[] {
  if (!Array.isArray(value)) return []
  return value.flatMap(item => {
    if (!isRecord(item) || typeof item.identifier !== 'string' || typeof item.url !== 'string' || typeof item.title !== 'string') return []
    if (item.trackNum !== undefined && item.trackNum !== null && (!Number.isSafeInteger(item.trackNum) || Number(item.trackNum) < 0)) return []
    if (item.date !== undefined && typeof item.date !== 'string') return []
    if (item.venue !== undefined && typeof item.venue !== 'string') return []
    if (item.addedAt !== undefined && (!Number.isSafeInteger(item.addedAt) || Number(item.addedAt) < 0)) return []
    return [{
      identifier: item.identifier,
      url: item.url,
      title: item.title,
      ...(typeof item.trackNum === 'number' ? { trackNum: item.trackNum } : {}),
      ...(typeof item.date === 'string' ? { date: item.date } : {}),
      ...(typeof item.venue === 'string' ? { venue: item.venue } : {}),
      addedAt: typeof item.addedAt === 'number' ? item.addedAt : 0
    }]
  })
}

function getBuilderQueueSnapshot(): Item[] {
  if (typeof window === 'undefined') return EMPTY_ITEMS
  const raw = window.localStorage.getItem(KEY)
  if (raw === builderQueueRaw) return builderQueueSnapshot
  builderQueueRaw = raw
  try { builderQueueSnapshot = parseBuilderQueue(JSON.parse(raw ?? '[]')) } catch { builderQueueSnapshot = EMPTY_ITEMS }
  return builderQueueSnapshot
}

function subscribeBuilderQueue(listener: () => void) {
  if (typeof window === 'undefined') return () => {}
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(LEGACY_QUEUE_EVENT, listener)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(LEGACY_QUEUE_EVENT, listener)
  }
}

function writeBuilderQueue(items: Item[]) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(KEY, JSON.stringify(items))
  builderQueueRaw = null
  window.dispatchEvent(new Event(LEGACY_QUEUE_EVENT))
}

export default function BuilderQueue() {
  const items = useSyncExternalStore(subscribeBuilderQueue, getBuilderQueueSnapshot, () => EMPTY_ITEMS)
  const remove = (url: string) => writeBuilderQueue(items.filter(i => i.url !== url))
  const clear = () => writeBuilderQueue([])

  if (items.length === 0) return null

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong>Queued Tracks ({items.length})</strong>
        <button className="btn" onClick={clear}>Clear</button>
      </div>
      <ul style={{ marginTop: 8 }}>
        {items.map(i => (
          <li key={i.url} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0' }}>
            <span style={{ flex: 1 }}>{i.title}</span>
            <button className="btn" onClick={() => remove(i.url)}>Remove</button>
          </li>
        ))}
      </ul>
      <p role="status" style={{ marginBottom: 0, opacity: 0.8 }}>
        Legacy queue playback is temporarily unavailable. Saved queue items and builder drafts remain unchanged.
      </p>
    </div>
  )
}