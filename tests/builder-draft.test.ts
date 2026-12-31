import { afterEach, describe, expect, it, vi } from 'vitest'
import { DRAFT_KEY, DRAFT_READ_ONLY_MESSAGE, DRAFT_SAVE_ERROR_MESSAGE, duplicateItem, durationSummary, emptyDraft, formatDuration, LEGACY_ITEMS_KEY, LEGACY_META_KEY, loadDraft, moveItem, parseDraft, positionFeedback, queueFromDraft, readSynchronizedDraft, removalFeedback, removeItem, saveDraft, updateSynchronizedDraft, withSynchronizedDraft } from '../lib/builder/draft'
import type { Draft, DraftItem, DraftLocks } from '../lib/builder/draft'
import { PlaybackController } from '../lib/player/controller'
import { createDevToneQueue, createDevToneSources } from '../lib/player/dev-tones'
import { PlaybackEngine } from '../lib/player/engine'
import type { PlaybackMediaPort, PlaybackQueueEntry } from '../lib/player/types'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function storage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) }
  }
}

function tone(id: string, index = 0): DraftItem {
  const entry: PlaybackQueueEntry = createDevToneQueue()[index]
  const identity: Omit<PlaybackQueueEntry, 'entryId'> = {
    recordingId: entry.recordingId,
    trackId: entry.trackId,
    title: entry.title,
    date: entry.date,
    venue: entry.venue,
    durationSeconds: entry.durationSeconds,
    sourceType: entry.sourceType
  }
  return { id, section: 'Set One', title: identity.title, segue: false, identity, legacy: false }
}

function locks(): DraftLocks {
  let pending: Promise<void> = Promise.resolve()
  return {
    request<T>(_name: string, callback: () => T | PromiseLike<T>): Promise<T> {
      const result = pending.then(() => callback())
      pending = result.then(() => undefined, () => undefined)
      return result
    }
  }
}

describe('local builder drafts', () => {
  it('migrates URL-titled entries without copying URLs or dropping other entries', () => {
    const original = JSON.stringify([
      { title: `https://example.test/${'a'.repeat(600)}.mp3`, date: '1977-05-08', trackNum: 1 },
      { title: 'Other song', venue: 'Hall', segue: true }
    ])
    const local = storage({ [LEGACY_ITEMS_KEY]: original })
    let id = 0
    const migrated = loadDraft(local, () => `id-${++id}`).draft
    expect(migrated.items.map(item => item.title)).toEqual(['Untitled legacy track', 'Other song'])
    expect(migrated.items[0].legacyContext).toMatchObject({ date: '1977-05-08', trackNum: 1 })
    saveDraft(local, migrated)
    expect(local.getItem(LEGACY_ITEMS_KEY)).toBe(original)
    expect(local.getItem(DRAFT_KEY)).not.toContain('example.test')
    expect(queueFromDraft(migrated)).toEqual([])
  })

  it('serializes competing first migration, additions and edits across tabs', async () => {
    const original = JSON.stringify([{ title: 'Legacy', segue: false }])
    const local = storage({ [LEGACY_ITEMS_KEY]: original })
    const shared = locks()
    let id = 0
    const makeId = () => `id-${++id}`
    const first = readSynchronizedDraft(local, shared, makeId)
    const second = readSynchronizedDraft(local, shared, makeId)
    const add = updateSynchronizedDraft(local, shared, makeId, draft => ({ ...draft, items: [...draft.items, tone('added')] }))
    const anotherAdd = updateSynchronizedDraft(local, shared, makeId, draft => ({ ...draft, items: [...draft.items, tone('added-two', 1)] }))
    const edit = updateSynchronizedDraft(local, shared, makeId, draft => ({ ...draft, title: 'Edited' }))
    const [firstRead, secondRead] = await Promise.all([first, second, add, anotherAdd, edit])
    expect(firstRead.migrated).toBe(true)
    expect(secondRead.migrated).toBe(false)
    expect(secondRead.draft.items[0].id).toBe(firstRead.draft.items[0].id)
    const result = loadDraft(local, makeId).draft
    expect(result.title).toBe('Edited')
    expect(result.items.map(item => item.title)).toEqual(['Legacy', 'C tone', 'E tone'])
    expect(local.getItem(LEGACY_ITEMS_KEY)).toBe(original)
  })

  it('refuses writes without locks and preserves data when storage is blocked', async () => {
    const original = JSON.stringify([{ title: 'Legacy' }])
    const local = storage({ [LEGACY_ITEMS_KEY]: original })
    expect((await readSynchronizedDraft(local, null, () => 'id')).draft.items).toHaveLength(1)
    await expect(updateSynchronizedDraft(local, null, () => 'id', draft => draft)).rejects.toThrow('Web Locks')
    expect(local.getItem(DRAFT_KEY)).toBeNull()
    const blocked = { getItem: local.getItem, setItem: () => { throw new Error('blocked') } }
    await expect(readSynchronizedDraft(blocked, locks(), () => 'id')).rejects.toThrow('blocked')
    await expect(updateSynchronizedDraft(blocked, locks(), () => 'id', draft => draft)).rejects.toThrow('blocked')
    await expect(readSynchronizedDraft({ getItem: () => { throw new Error('blocked read') }, setItem: local.setItem }, locks(), () => 'id')).rejects.toThrow('blocked read')
    expect(local.getItem(LEGACY_ITEMS_KEY)).toBe(original)
    expect(local.getItem(DRAFT_KEY)).toBeNull()
    await expect(withSynchronizedDraft(local, null, () => 'id', queueFromDraft)).rejects.toThrow('Web Locks')
    expect(DRAFT_READ_ONLY_MESSAGE).toMatch(/Web Locks.*HTTPS.*storage/i)
    expect(DRAFT_SAVE_ERROR_MESSAGE).toMatch(/storage.*space.*Web Locks.*HTTPS/i)
  })

  it('views legacy items with temporary distinct identities without locks or UUIDs', async () => {
    const original = JSON.stringify([{ title: 'Same track' }, { title: 'Same track' }, { title: 'Another track' }])
    const meta = JSON.stringify({ title: 'Old show' })
    const local = storage({ [LEGACY_ITEMS_KEY]: original, [LEGACY_META_KEY]: meta })
    const write = vi.spyOn(local, 'setItem')
    const unavailableId = vi.fn(() => { throw new Error('randomUUID unavailable') })

    const first = await readSynchronizedDraft(local, null, unavailableId)
    const second = await readSynchronizedDraft(local, null, unavailableId)
    const ids = first.draft.items.map(item => item.id)
    expect(first.draft.title).toBe('Old show')
    expect(first.draft.items.map(item => item.title)).toEqual(['Same track', 'Same track', 'Another track'])
    expect(new Set(ids).size).toBe(3)
    expect(second.draft.items.map(item => item.id)).toEqual(ids)
    expect(unavailableId).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
    expect(local.getItem(LEGACY_ITEMS_KEY)).toBe(original)
    expect(local.getItem(LEGACY_META_KEY)).toBe(meta)
    expect(local.getItem(DRAFT_KEY)).toBeNull()
    expect(DRAFT_READ_ONLY_MESSAGE).toMatch(/read-only/i)
    await expect(updateSynchronizedDraft(local, null, unavailableId, draft => draft)).rejects.toThrow('Web Locks')
    await expect(withSynchronizedDraft(local, null, unavailableId, queueFromDraft)).rejects.toThrow('Web Locks')
    expect(write).not.toHaveBeenCalled()

    let persistentId = 0
    const migrated = await readSynchronizedDraft(local, locks(), () => `persistent-${persistentId++}`)
    expect(migrated.draft.items.map(item => item.id)).toEqual(['persistent-0', 'persistent-1', 'persistent-2'])
    expect(write).toHaveBeenCalledOnce()
    expect(local.getItem(LEGACY_ITEMS_KEY)).toBe(original)
    expect(local.getItem(LEGACY_META_KEY)).toBe(meta)
    expect(JSON.parse(local.getItem(DRAFT_KEY)!)).toEqual(migrated.draft)
  })

  it('preserves the draft when the browser rejects a lock request', async () => {
    const saved = JSON.stringify({ ...emptyDraft(), items: [tone('existing')] })
    const local = storage({ [DRAFT_KEY]: saved })
    const denied: DraftLocks = { request: async () => { throw new DOMException('Denied', 'SecurityError') } }
    await expect(updateSynchronizedDraft(local, denied, () => 'id', draft => ({ ...draft, title: 'Lost' }))).rejects.toThrow()
    await expect(withSynchronizedDraft(local, denied, () => 'id', queueFromDraft)).rejects.toThrow()
    expect(local.getItem(DRAFT_KEY)).toBe(saved)
  })

  it('waits for pending writes and loads the latest queue inside the lock', async () => {
    const local = storage()
    const shared = locks()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const held = shared.request(DRAFT_KEY, () => gate)
    const edit = updateSynchronizedDraft(local, shared, () => 'unused', draft => ({ ...draft, items: [...draft.items, tone('added')] }))
    const replace = vi.fn()
    const load = withSynchronizedDraft(local, shared, () => 'unused', draft => {
      const queue = queueFromDraft(draft)
      replace(queue)
      return queue
    })
    const laterEdit = updateSynchronizedDraft(local, shared, () => 'unused', draft => ({ ...draft, items: [...draft.items, tone('later', 1)] }))
    await Promise.resolve()
    expect(replace).not.toHaveBeenCalled()
    release()
    await Promise.all([held, edit])
    const queue = await load
    expect(replace).toHaveBeenCalledOnce()
    expect(queue.map(entry => entry.entryId)).toEqual(['added'])
    expect(JSON.stringify(queue)).not.toMatch(/https?:\/\/|playbackUrl|audioUrl/)
    await laterEdit
    expect(loadDraft(local, () => 'unused').draft.items.map(item => item.id)).toEqual(['added', 'later'])
  })

  it('does not replace a newer player intent after a delayed draft lock, and still saves later edits', async () => {
    const local = storage()
    const shared = locks()
    saveDraft(local, { ...emptyDraft(), items: [tone('old')] })
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const held = shared.request(DRAFT_KEY, () => gate)
    const controller = new PlaybackController()
    const replace = vi.spyOn(controller, 'replace')
    const intent = controller.beginIntent()
    const load = withSynchronizedDraft(local, shared, () => 'unused', draft =>
      controller.replaceIfCurrentIntent(intent, queueFromDraft(draft)))
    controller.replace(createDevToneQueue())
    const edit = updateSynchronizedDraft(local, shared, () => 'unused', draft => ({ ...draft, title: 'Saved after load' }))
    release()
    await held
    expect(await load).toBe(false)
    expect(replace).toHaveBeenCalledOnce()
    await edit
    expect(loadDraft(local, () => 'unused').draft.title).toBe('Saved after load')
  })

  it('does not replace the player when navigation aborts a pending studio lock', async () => {
    const local = storage()
    const shared = locks()
    saveDraft(local, { ...emptyDraft(), items: [tone('old')] })
    let release!: () => void
    const held = shared.request(DRAFT_KEY, () => new Promise<void>(resolve => { release = resolve }))
    await Promise.resolve()
    const controller = new PlaybackController()
    const replace = vi.spyOn(controller, 'replace')
    const intent = controller.beginIntent()
    const lifetime = new AbortController()
    const load = withSynchronizedDraft(local, shared, () => 'unused', draft =>
      controller.replaceIfCurrentIntent(intent, queueFromDraft(draft), lifetime.signal))
    lifetime.abort()
    release()
    await held
    expect(await load).toBe(false)
    expect(replace).not.toHaveBeenCalled()
  })

  it('does not undo a studio queue replacement completed before navigation', () => {
    const controller = new PlaybackController()
    const replace = vi.spyOn(controller, 'replace')
    const lifetime = new AbortController()
    expect(controller.replaceIfCurrentIntent(controller.beginIntent(), createDevToneQueue(), lifetime.signal)).toBe(true)
    lifetime.abort()
    expect(replace).toHaveBeenCalledOnce()
  })

  it('migrates without changing legacy data or migrating media URLs into the queue', () => {
    const oldItems = JSON.stringify([{ id: 'old', title: 'A track', segue: true, url: 'https://example.test/secret.mp3', identifier: 'old-id', date: '1977-05-08', venue: 'Venue', trackNum: 2 }])
    const oldMeta = JSON.stringify({ title: 'My old show' })
    const local = storage({ [LEGACY_ITEMS_KEY]: oldItems, [LEGACY_META_KEY]: oldMeta })
    const loaded = loadDraft(local, () => 'new-id')
    expect(loaded.migrated).toBe(true)
    expect(loaded.draft).toMatchObject({ title: 'My old show', items: [{ id: 'new-id', title: 'A track', segue: true, legacy: true, identity: null, legacyContext: { date: '1977-05-08', venue: 'Venue', trackNum: 2 } }] })
    saveDraft(local, loaded.draft)
    expect(local.getItem(LEGACY_ITEMS_KEY)).toBe(oldItems)
    expect(local.getItem(LEGACY_META_KEY)).toBe(oldMeta)
    expect(local.getItem(DRAFT_KEY)).not.toContain('example.test')
    expect(queueFromDraft(loaded.draft)).toEqual([])
    expect(loadDraft(local, () => 'unused')).toEqual({ draft: loaded.draft, migrated: false })
  })

  it('does not overwrite invalid legacy or versioned data', () => {
    const local = storage({ [LEGACY_ITEMS_KEY]: '{broken' })
    expect(() => loadDraft(local, () => 'id')).toThrow()
    expect(local.getItem(LEGACY_ITEMS_KEY)).toBe('{broken')
    expect(local.getItem(DRAFT_KEY)).toBeNull()
    local.setItem(DRAFT_KEY, JSON.stringify({ version: 2, items: [] }))
    expect(() => loadDraft(local, () => 'id')).toThrow()
  })

  it('rejects duplicate IDs, malformed identities and media URLs', () => {
    const first = tone('one')
    const draft: Draft = { ...emptyDraft(), items: [first] }
    expect(parseDraft({ ...draft, items: [first, first] })).toBeNull()
    expect(parseDraft({ ...draft, items: [{ ...first, identity: { ...first.identity, url: 'https://example.test/audio' } }] })).toBeNull()
    expect(parseDraft({ ...draft, items: [{ ...first, identity: { ...first.identity, trackId: 'https://example.test/audio' } }] })).toBeNull()
    expect(parseDraft({ ...draft, items: [{ ...first, identity: null }] })).toBeNull()
    expect(() => saveDraft(storage(), { ...draft, items: [first, first] })).toThrow()
  })

  it('reorders and moves sections, duplicates with unique IDs, removes, and restores autosaved data', () => {
    let draft: Draft = { ...emptyDraft(), title: 'Test show', items: [tone('one'), tone('two', 1), tone('three', 2)] }
    draft = moveItem(draft, 'three', 'Set One', 'one')
    expect(draft.items.map(item => item.id)).toEqual(['three', 'one', 'two'])
    draft = moveItem(draft, 'one', 'Encore')
    draft = duplicateItem(draft, 'one', 'copy')
    expect(duplicateItem(draft, 'one', 'copy')).toBe(draft)
    draft = removeItem(draft, 'two')
    expect(moveItem(draft, 'missing', 'Set Two')).toBe(draft)
    const local = storage()
    saveDraft(local, draft)
    const restored = loadDraft(local, () => 'unused').draft
    expect(restored).toEqual(draft)
    expect(queueFromDraft(restored).map(entry => entry.entryId)).toEqual(['three', 'one', 'copy'])
    expect(queueFromDraft(restored).map(entry => entry.trackId)).toEqual(['dev-tone-g', 'dev-tone-c', 'dev-tone-c'])
  })

  it('identifies the focus target and announces the destination or removal', () => {
    const original = { ...emptyDraft(), items: [tone('one'), tone('two', 1)] }
    const moved = moveItem(original, 'one', 'Encore')
    expect(positionFeedback(moved, 'one')).toEqual({ message: 'C tone moved to Encore, position 1.', focus: 'one' })
    expect(removalFeedback(original, 'one')).toEqual({ message: 'C tone removed from Set One.', focus: 'two' })
    expect(removalFeedback(original, 'two').focus).toBe('one')
    expect(removalFeedback(moved, 'one').focus).toBe('title')
    expect(positionFeedback(moved, 'missing').focus).toBe('title')
  })

  it('distinguishes known from unknown individual and total durations', () => {
    const first = tone('one')
    const unknown = { ...tone('two', 1), identity: { ...tone('two', 1).identity!, durationSeconds: null } }
    expect(formatDuration(null)).toBe('Unknown')
    expect(formatDuration(3605)).toBe('1:00:05')
    expect(durationSummary([])).toBe('0:00')
    expect(durationSummary([unknown])).toBe('Duration unknown')
    expect(durationSummary([first, unknown])).toBe('0:03 + 1 unknown')
  })

  it('loads edited synthetic tracks through the existing controller and development resolver', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://app.test' } })
    let counter = 0
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:https://app.test/tone-${++counter}`)
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    let sourceUrl: string | null = null
    const media: PlaybackMediaPort = {
      setSource(source) { sourceUrl = source?.url ?? null },
      async play() {}, pause() {}, seek() {}, setVolume() {}, setMuted() {}
    }
    const sources = createDevToneSources()
    const engine = new PlaybackEngine({ media, resolver: sources.resolver, sourcePolicy: sources.sourcePolicy })
    const controller = new PlaybackController()
    controller.attach(engine)
    const draft = duplicateItem(moveItem({ ...emptyDraft(), items: [tone('one'), tone('two', 1)] }, 'two', 'Encore'), 'two', 'copy')
    controller.replace(queueFromDraft(draft))
    await controller.play()
    expect(engine.getState().status).toBe('playing')
    expect(engine.getState().queue.map(item => item.entryId)).toEqual(['one', 'two', 'copy'])
    expect(sourceUrl).toBe('blob:https://app.test/tone-1')
    sources.dispose()
  })

  it('loads identity-only entries into the existing player without bypassing default deny', async () => {
    let sourceCalls = 0
    const media: PlaybackMediaPort = {
      setSource(source) { if (source) sourceCalls += 1 },
      async play() {}, pause() {}, seek() {}, setVolume() {}, setMuted() {}
    }
    const draft = { ...emptyDraft(), items: [tone('one')] }
    const engine = new PlaybackEngine({ media })
    engine.replace(queueFromDraft(draft))
    expect(engine.getState().queue[0].trackId).toBe('dev-tone-c')
    await engine.play()
    expect(engine.getState().status).toBe('error')
    expect(sourceCalls).toBe(0)
  })
})