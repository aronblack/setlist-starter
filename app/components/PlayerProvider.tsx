'use client'
import React, { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react'

export type QueueItem = {
  identifier: string
  url: string
  title: string
  trackNum?: number | null
  date?: string
  venue?: string
  addedAt?: number
}

type Ctx = {
  queue: QueueItem[]
  current: number
  playing: boolean
  enqueue: (item: QueueItem | QueueItem[]) => void
  remove: (url: string) => void
  clear: () => void
  playAt: (index: number) => void
  toggle: () => void
  next: () => void
  prev: () => void
}

const PlayerCtx = createContext<Ctx | null>(null)

// Safe hook: returns no-ops if provider isn’t mounted
export function usePlayer(): Ctx {
  const ctx = useContext(PlayerCtx)
  if (ctx) return ctx
  return {
    queue: [], current: 0, playing: false,
    enqueue: () => {}, remove: () => {}, clear: () => {},
    playAt: () => {}, toggle: () => {}, next: () => {}, prev: () => {},
  }
}

const KEY_QUEUE = 'gd:builder:queue'
const LEGACY_QUEUE_EVENT = 'gd:builder:queue-changed'
const SERVER_QUEUE: QueueItem[] = []
let legacyQueueRaw: string | null = null
let legacyQueueSnapshot: QueueItem[] = SERVER_QUEUE

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseLegacyQueue(value: unknown): QueueItem[] {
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
      ...(typeof item.addedAt === 'number' ? { addedAt: item.addedAt } : {})
    }]
  })
}

function getLegacyQueueSnapshot(): QueueItem[] {
  if (typeof window === 'undefined') return SERVER_QUEUE
  const raw = window.localStorage.getItem(KEY_QUEUE)
  if (raw === legacyQueueRaw) return legacyQueueSnapshot
  legacyQueueRaw = raw
  try {
    legacyQueueSnapshot = parseLegacyQueue(JSON.parse(raw ?? '[]'))
  } catch {
    legacyQueueSnapshot = SERVER_QUEUE
  }
  return legacyQueueSnapshot
}

function subscribeLegacyQueue(listener: () => void) {
  if (typeof window === 'undefined') return () => {}
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY_QUEUE || event.key === null) listener()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(LEGACY_QUEUE_EVENT, listener)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(LEGACY_QUEUE_EVENT, listener)
  }
}

function emitLegacyQueueChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LEGACY_QUEUE_EVENT))
}

export function persistLegacyQueueChange(storage: Pick<Storage, 'setItem'>, queue: QueueItem[], loaded: boolean, revision: number, savedRevision: number): number {
  if (!loaded || revision === savedRevision) return savedRevision
  try { storage.setItem(KEY_QUEUE, JSON.stringify(queue)) } catch {}
  return revision
}

export default function PlayerProvider({ children }: { children: React.ReactNode }) {
  const queue = useSyncExternalStore(subscribeLegacyQueue, getLegacyQueueSnapshot, () => SERVER_QUEUE)

  const writeQueue = useCallback((next: QueueItem[]) => {
    try { window.localStorage.setItem(KEY_QUEUE, JSON.stringify(next)) } catch {}
    legacyQueueRaw = null
    emitLegacyQueueChange()
  }, [])

  const api = useMemo<Ctx>(() => ({
    queue,
    current: 0,
    playing: false,
    enqueue: (item) => {
      const toAdd = Array.isArray(item) ? item : [item]
      const map = new Map(queue.map(x => [x.url, x]))
      toAdd.forEach(x => map.set(x.url, { ...x, addedAt: x.addedAt ?? Date.now() }))
      writeQueue(Array.from(map.values()))
    },
    remove: (url) => writeQueue(queue.filter(x => x.url !== url)),
    clear: () => writeQueue([]),
    playAt: () => {},
    toggle: () => {},
    next: () => {},
    prev: () => {}
  }), [queue, writeQueue])

  return <PlayerCtx.Provider value={api}>{children}</PlayerCtx.Provider>
}