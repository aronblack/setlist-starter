'use client'
import { useState } from 'react'
import BuilderQueue from '@/app/components/BuilderQueue'
import type { QueueItem } from '@/app/components/PlayerProvider'

type Item = { id: string, title: string, segue: boolean }
const KEY = 'gd:builder:queue'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readQueue(): QueueItem[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) || '[]')
    if (!Array.isArray(value)) return []
    return value.flatMap(item => {
      if (!isRecord(item)) return []
      const candidate = item
      if (typeof candidate.identifier !== 'string' || typeof candidate.url !== 'string' || typeof candidate.title !== 'string') return []
      if (candidate.trackNum !== undefined && candidate.trackNum !== null && (!Number.isSafeInteger(candidate.trackNum) || Number(candidate.trackNum) < 0)) return []
      if (candidate.date !== undefined && typeof candidate.date !== 'string') return []
      if (candidate.venue !== undefined && typeof candidate.venue !== 'string') return []
      if (candidate.addedAt !== undefined && (!Number.isSafeInteger(candidate.addedAt) || Number(candidate.addedAt) < 0)) return []
      return [{
        identifier: candidate.identifier,
        url: candidate.url,
        title: candidate.title,
        ...(typeof candidate.trackNum === 'number' ? { trackNum: candidate.trackNum } : {}),
        ...(typeof candidate.date === 'string' ? { date: candidate.date } : {}),
        ...(typeof candidate.venue === 'string' ? { venue: candidate.venue } : {}),
        ...(typeof candidate.addedAt === 'number' ? { addedAt: candidate.addedAt } : {})
      }]
    })
  } catch { return [] }
}

export default function BuilderPage() {
  const [title, setTitle] = useState('My Setlist')
  const [items, setItems] = useState<Item[]>([])

  const add = () =>
    setItems(xs => xs.concat({ id: Math.random().toString(36).slice(2), title: 'Song', segue: false }))

  const toggle = (id: string) =>
    setItems(xs => xs.map(x => x.id === id ? { ...x, segue: !x.segue } : x))

  const addQueued = () => {
    const queued = readQueue()
    if (!Array.isArray(queued) || queued.length === 0) {
      alert('Queue is empty')
      return
    }
    setItems(xs => xs.concat(
      queued.map(t => ({
        id: Math.random().toString(36).slice(2),
        title: t.title || t.url || 'Track',
        segue: false,
      }))
    ))
  }

  return (
    <main className='container'>
      <h1>Setlist Builder</h1>

      <div className='row' style={{ marginTop: 10, gap: 8 }}>
        <input value={title} onChange={e => setTitle(e.target.value)} />
        <button className='btn' onClick={add}>Add song</button>
        <button className='btn' onClick={addQueued}>Add queued to setlist</button>
      </div>

      <BuilderQueue />

      <div className='card' style={{ marginTop: 16 }}>
        {items.length === 0 && <div>Drop tracks here or use “Add queued to setlist”</div>}
        {items.map((x, i) => (
          <div key={x.id} className='row' style={{ justifyContent: 'space-between' }}>
            <div>{i + 1}. {x.title}</div>
            <button className='btn' onClick={() => toggle(x.id)}>{x.segue ? '>' : '•'}</button>
          </div>
        ))}
      </div>
    </main>
  )
}
