import { replaceQueue } from '../player/queue'
import type { PlaybackQueueEntry } from '../player/types'

export const DRAFT_KEY = 'gd:builder:draft:v1'
export const LEGACY_ITEMS_KEY = 'gd:builder:items'
export const LEGACY_META_KEY = 'gd:builder:meta'
export const SECTIONS = ['Set One', 'Set Two', 'Encore'] as const
export type Section = typeof SECTIONS[number]

export interface DraftItem {
  id: string
  section: Section
  title: string
  segue: boolean
  identity: Omit<PlaybackQueueEntry, 'entryId'> | null
  legacy: boolean
  legacyContext?: { date: string | null; venue: string | null; trackNum: number | null }
}

export interface Draft {
  version: 1
  title: string
  items: DraftItem[]
}

export interface DraftStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface DraftLocks {
  request<T>(name: string, callback: () => T | PromiseLike<T>): Promise<T>
}

export const DRAFT_CHANGED_EVENT = 'gd:builder:draft-changed'
export const DRAFT_READ_ONLY_MESSAGE = 'This draft is read-only. Draft editing and player loading are unavailable here. Use a current browser that supports Web Locks over HTTPS, and allow site storage.'
export const DRAFT_SAVE_ERROR_MESSAGE = 'Could not save. Allow site storage, check available space, and use a browser that supports Web Locks over HTTPS.'

export const emptyDraft = (): Draft => ({ version: 1, title: 'My Setlist', items: [] })

export function formatDuration(seconds: number | null): string {
  if (seconds === null) return 'Unknown'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remainder = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`
}

export function durationSummary(items: DraftItem[]): string {
  const known = items.reduce((total, item) => total + (item.identity?.durationSeconds ?? 0), 0)
  const unknown = items.filter(item => item.identity?.durationSeconds == null).length
  if (!items.length) return '0:00'
  if (unknown === items.length) return 'Duration unknown'
  return `${formatDuration(known)}${unknown ? ` + ${unknown} unknown` : ''}`
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 500 && !/https?:\/\//i.test(value)
}

const DRAFT_IDENTITY_KEYS = new Set([
  'recordingId',
  'trackId',
  'title',
  'date',
  'venue',
  'durationSeconds',
  'sourceType'
])

function hasOnlyDraftIdentityKeys(value: Record<string, unknown>): boolean {
  return Object.keys(value).every(key => DRAFT_IDENTITY_KEYS.has(key))
}

export function parseDraft(value: unknown): Draft | null {
  if (!record(value) || value.version !== 1 || typeof value.title !== 'string' || value.title.length > 500 || !Array.isArray(value.items) || value.items.length > 500) return null
  const items: DraftItem[] = []
  const ids = new Set<string>()
  for (const raw of value.items) {
    if (!record(raw) || !safeText(raw.id) || ids.has(raw.id) || !safeText(raw.title) || typeof raw.segue !== 'boolean' || typeof raw.legacy !== 'boolean' || !SECTIONS.some(section => section === raw.section)) return null
    let identity: DraftItem['identity'] = null
    if (raw.identity !== null) {
      if (!record(raw.identity) || raw.legacy || 'entryId' in raw.identity || !hasOnlyDraftIdentityKeys(raw.identity)) return null
      if (!safeText(raw.identity.recordingId) || !safeText(raw.identity.trackId) || !safeText(raw.identity.title)) return null
      if (raw.identity.date !== null && (typeof raw.identity.date !== 'string' || !safeText(raw.identity.date))) return null
      if (raw.identity.venue !== null && (typeof raw.identity.venue !== 'string' || !safeText(raw.identity.venue))) return null
      if (raw.identity.sourceType !== null && (typeof raw.identity.sourceType !== 'string' || !safeText(raw.identity.sourceType))) return null
      if (raw.identity.durationSeconds !== null && (typeof raw.identity.durationSeconds !== 'number' || !Number.isFinite(raw.identity.durationSeconds) || raw.identity.durationSeconds < 0 || raw.identity.durationSeconds > 24 * 60 * 60)) return null
      try {
        const entry: PlaybackQueueEntry = {
          entryId: raw.id,
          recordingId: raw.identity.recordingId,
          trackId: raw.identity.trackId,
          title: raw.identity.title,
          date: raw.identity.date,
          venue: raw.identity.venue,
          durationSeconds: raw.identity.durationSeconds,
          sourceType: raw.identity.sourceType
        }
        const [safeEntry] = replaceQueue([entry])
        identity = draftIdentity(safeEntry)
      } catch {
        return null
      }
    } else if (!raw.legacy) return null
    let legacyContext: DraftItem['legacyContext']
    if (raw.legacyContext !== undefined) {
      const context = raw.legacyContext
      if (!raw.legacy || !record(context) || (context.date !== null && !safeText(context.date)) || (context.venue !== null && !safeText(context.venue)) || (context.trackNum !== null && (typeof context.trackNum !== 'number' || !Number.isSafeInteger(context.trackNum) || context.trackNum < 0))) return null
      legacyContext = { date: context.date as string | null, venue: context.venue as string | null, trackNum: context.trackNum as number | null }
    }
    ids.add(raw.id)
    items.push({ id: raw.id, section: raw.section as Section, title: raw.title, segue: raw.segue, identity, legacy: raw.legacy, ...(legacyContext ? { legacyContext } : {}) })
  }
  return { version: 1, title: value.title, items }
}

export function loadDraft(storage: DraftStorage, makeId: () => string): { draft: Draft; migrated: boolean } {
  const saved = storage.getItem(DRAFT_KEY)
  if (saved !== null) {
    const draft = parseDraft(JSON.parse(saved) as unknown)
    if (!draft) throw new Error('Saved draft is invalid')
    return { draft, migrated: false }
  }
  const legacyItems = storage.getItem(LEGACY_ITEMS_KEY)
  const legacyMeta = storage.getItem(LEGACY_META_KEY)
  if (legacyItems === null && legacyMeta === null) return { draft: emptyDraft(), migrated: false }
  const items: unknown = legacyItems === null ? [] : JSON.parse(legacyItems)
  const meta: unknown = legacyMeta === null ? {} : JSON.parse(legacyMeta)
  if (!Array.isArray(items) || items.length > 500 || !record(meta) || (meta.title !== undefined && (typeof meta.title !== 'string' || meta.title.length > 500))) throw new Error('Legacy draft is invalid')
  const migrated: Draft = {
    version: 1,
    title: typeof meta.title === 'string' ? meta.title : 'My Setlist',
    items: items.map(item => {
      if (!record(item) || typeof item.title !== 'string' || !item.title.trim() || (item.title.length > 500 && !/https?:\/\//i.test(item.title)) || (item.segue !== undefined && typeof item.segue !== 'boolean')) throw new Error('Legacy draft is invalid')
      const date = item.date == null ? null : item.date
      const venue = item.venue == null ? null : item.venue
      const trackNum = item.trackNum == null ? null : item.trackNum
      if ((date !== null && !safeText(date)) || (venue !== null && !safeText(venue)) || (trackNum !== null && (typeof trackNum !== 'number' || !Number.isSafeInteger(trackNum) || trackNum < 0))) throw new Error('Legacy draft is invalid')
      return { id: makeId(), section: 'Set One', title: safeText(item.title) ? item.title : 'Untitled legacy track', segue: item.segue === true, identity: null, legacy: true, legacyContext: { date: date as string | null, venue: venue as string | null, trackNum: trackNum as number | null } }
    })
  }
  const validated = parseDraft(migrated)
  if (!validated) throw new Error('Legacy draft is invalid')
  return { draft: validated, migrated: true }
}

export function saveDraft(storage: DraftStorage, draft: Draft): void {
  const validated = parseDraft(draft)
  if (!validated) throw new Error('Draft is invalid')
  storage.setItem(DRAFT_KEY, JSON.stringify(validated))
}

export async function readSynchronizedDraft(storage: DraftStorage, locks: DraftLocks | null, makeId: () => string): Promise<{ draft: Draft; migrated: boolean }> {
  if (!locks) {
    let index = 0
    return loadDraft(storage, () => `temporary-legacy-${index++}`)
  }
  return locks.request(DRAFT_KEY, () => {
    const loaded = loadDraft(storage, makeId)
    if (loaded.migrated) saveDraft(storage, loaded.draft)
    return loaded
  })
}

export async function withSynchronizedDraft<T>(storage: DraftStorage, locks: DraftLocks | null, makeId: () => string, use: (draft: Draft) => T): Promise<T> {
  if (!locks) throw new Error('Safe draft loading requires Web Locks')
  return locks.request(DRAFT_KEY, () => {
    const loaded = loadDraft(storage, makeId)
    if (loaded.migrated) saveDraft(storage, loaded.draft)
    return use(loaded.draft)
  })
}

export async function updateSynchronizedDraft(storage: DraftStorage, locks: DraftLocks | null, makeId: () => string, change: (draft: Draft) => Draft): Promise<Draft> {
  if (!locks) throw new Error('Safe draft editing requires Web Locks')
  return locks.request(DRAFT_KEY, () => {
    const { draft } = loadDraft(storage, makeId)
    const next = change(draft)
    saveDraft(storage, next)
    return next
  })
}

export function moveItem(draft: Draft, id: string, section: Section, beforeId?: string): Draft {
  const item = draft.items.find(entry => entry.id === id)
  if (!item || (beforeId && (beforeId === id || !draft.items.some(entry => entry.id === beforeId && entry.section === section)))) return draft
  const items = draft.items.filter(entry => entry.id !== id)
  const target = beforeId ? items.findIndex(entry => entry.id === beforeId) : -1
  const last = items.reduce((index, entry, current) => entry.section === section ? current : index, -1)
  items.splice(target >= 0 ? target : last >= 0 ? last + 1 : items.length, 0, { ...item, section })
  return { ...draft, items }
}

export function duplicateItem(draft: Draft, id: string, newId: string): Draft {
  const index = draft.items.findIndex(item => item.id === id)
  if (index < 0 || !safeText(newId) || draft.items.some(item => item.id === newId)) return draft
  const items = [...draft.items]
  items.splice(index + 1, 0, { ...items[index], id: newId })
  return { ...draft, items }
}

export function removeItem(draft: Draft, id: string): Draft {
  if (!draft.items.some(item => item.id === id)) return draft
  return { ...draft, items: draft.items.filter(item => item.id !== id) }
}

export function positionFeedback(draft: Draft, id: string): { message: string; focus: string } {
  const item = draft.items.find(entry => entry.id === id)
  if (!item) return { message: 'Track is no longer in the draft.', focus: 'title' }
  const position = draft.items.filter(entry => entry.section === item.section).findIndex(entry => entry.id === id) + 1
  return { message: `${item.title} moved to ${item.section}, position ${position}.`, focus: id }
}

export function removalFeedback(draft: Draft, id: string): { message: string; focus: string } {
  const item = draft.items.find(entry => entry.id === id)
  if (!item) return { message: 'Track is no longer in the draft.', focus: 'title' }
  const entries = draft.items.filter(entry => entry.section === item.section)
  const index = entries.findIndex(entry => entry.id === id)
  return { message: `${item.title} removed from ${item.section}.`, focus: entries[index + 1]?.id ?? entries[index - 1]?.id ?? 'title' }
}

export function queueFromDraft(draft: Draft): PlaybackQueueEntry[] {
  const entries = SECTIONS.flatMap(section => draft.items.filter(item => item.section === section).flatMap(item => item.identity ? [{ ...item.identity, entryId: item.id }] : []))
  return replaceQueue(entries)
}

function draftIdentity(entry: PlaybackQueueEntry): Omit<PlaybackQueueEntry, 'entryId'> {
  return {
    recordingId: entry.recordingId,
    trackId: entry.trackId,
    title: entry.title,
    date: entry.date,
    venue: entry.venue,
    durationSeconds: entry.durationSeconds,
    sourceType: entry.sourceType
  }
}