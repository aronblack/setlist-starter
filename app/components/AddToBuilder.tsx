'use client'
import { useState } from 'react'
import { usePlayer } from '@/app/components/PlayerProvider'

type TrackInput = {
  identifier: string
  url: string
  title: string
  trackNum?: number | null
  date?: string
  venue?: string
}

type QueueItem = TrackInput & { addedAt: number }
const KEY = 'gd:builder:queue'
const LEGACY_QUEUE_EVENT = 'gd:builder:queue-changed'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readQueue(): QueueItem[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) || '[]')
    if (!Array.isArray(value)) return []
    return value.flatMap(item => {
      if (!isRecord(item) || typeof item.identifier !== 'string' || typeof item.url !== 'string' || typeof item.title !== 'string') return []
      if (typeof item.addedAt !== 'number' || !Number.isSafeInteger(item.addedAt) || item.addedAt < 0) return []
      return [{
        identifier: item.identifier,
        url: item.url,
        title: item.title,
        ...(typeof item.trackNum === 'number' ? { trackNum: item.trackNum } : {}),
        ...(typeof item.date === 'string' ? { date: item.date } : {}),
        ...(typeof item.venue === 'string' ? { venue: item.venue } : {}),
        addedAt: item.addedAt
      }]
    })
  } catch { return [] }
}
function writeQueue(items: QueueItem[]) {
  localStorage.setItem(KEY, JSON.stringify(items))
  window.dispatchEvent(new Event(LEGACY_QUEUE_EVENT))
}

export default function AddToBuilder({ track }: { track: TrackInput }) {
  const { enqueue } = usePlayer()
  const [added, setAdded] = useState(false)

  const add = () => {
    const items = readQueue()
    if (!items.some(i => i.url === track.url)) {
      items.push({ ...track, addedAt: Date.now() })
      writeQueue(items)
    }
    // Also enqueue for the playlist UI (no-op if PlayerProvider not mounted)
    enqueue({ ...track, addedAt: Date.now() })

    setAdded(true)
    setTimeout(() => setAdded(false), 1200)
  }

  return (
    <button className="btn" type="button" onClick={add} aria-label="Add to builder">
      {added ? 'Added ✓' : 'Add to Builder'}
    </button>
  )
}