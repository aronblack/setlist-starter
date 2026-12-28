import { describe, expect, it, vi } from 'vitest'
import { persistLegacyQueueChange } from '../app/components/PlayerProvider'
import type { QueueItem } from '../app/components/PlayerProvider'

describe('legacy player hydration', () => {
  it('does not write a hydrated snapshot over another tab and still saves explicit changes', () => {
    const original: QueueItem[] = [{ identifier: 'first', url: 'old', title: 'First' }]
    const anotherTab: QueueItem[] = [{ identifier: 'other', url: 'other', title: 'Other' }]
    let stored = JSON.stringify(anotherTab)
    const storage = { setItem: vi.fn((_key: string, value: string) => { stored = value }) }
    let revision = persistLegacyQueueChange(storage, [], false, 0, 0)
    revision = persistLegacyQueueChange(storage, original, true, 0, revision)
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(JSON.parse(stored)).toEqual(anotherTab)
    revision = persistLegacyQueueChange(storage, [...original, anotherTab[0]], true, 1, revision)
    expect(revision).toBe(1)
    expect(storage.setItem).toHaveBeenCalledOnce()
    expect(JSON.parse(stored)).toEqual([...original, anotherTab[0]])
    persistLegacyQueueChange(storage, original, true, 1, revision)
    expect(storage.setItem).toHaveBeenCalledOnce()
  })

  it('keeps storage errors from escaping explicit legacy edits', () => {
    const storage = { setItem: () => { throw new Error('blocked') } }
    expect(persistLegacyQueueChange(storage, [], true, 1, 0)).toBe(1)
  })
})