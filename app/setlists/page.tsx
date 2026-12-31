'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createSetlist, duplicateSetlist, initializeCollection, removeSetlist, type SetlistCollection } from '@/lib/builder/collection'

function makeId() { return crypto.randomUUID() }

export default function SetlistsPage() {
  const router = useRouter()
  const [collection, setCollection] = useState<SetlistCollection | null>(null)
  const [message, setMessage] = useState('Loading your setlists')
  const [pending, setPending] = useState(false)

  useEffect(() => {
    let active = true
    void initializeCollection(window.localStorage, navigator.locks ?? null, makeId).then(next => {
      if (active) { setCollection(next); setMessage('Saved on this device') }
    }).catch(() => {
      if (active) setMessage('Setlists could not be opened. Existing storage has not been changed.')
    })
    return () => { active = false }
  }, [])

  const create = async () => {
    if (!navigator.locks) { setMessage('Setlists require Web Locks in this browser. Editing is unavailable until storage locking is available.'); return }
    setPending(true)
    try {
      const result = await createSetlist(window.localStorage, navigator.locks, makeId)
      setCollection(result.collection)
      router.push(`/builder/studio?id=${encodeURIComponent(result.setlist.id)}`)
    } catch {
      setMessage('Could not create a setlist. Existing storage has not been changed.')
    } finally { setPending(false) }
  }

  const duplicate = async (id: string) => {
    if (!navigator.locks) return
    setPending(true)
    try {
      const result = await duplicateSetlist(window.localStorage, navigator.locks, id, makeId)
      setCollection(result.collection)
      setMessage('Setlist duplicated')
    } catch { setMessage('Could not duplicate the setlist.') } finally { setPending(false) }
  }

  const remove = async (id: string) => {
    if (!navigator.locks) return
    setPending(true)
    try { setCollection(await removeSetlist(window.localStorage, navigator.locks, id)); setMessage('Setlist removed') }
    catch { setMessage('Could not remove the setlist.') } finally { setPending(false) }
  }

  return (
    <main className='collection-page container'>
      <p className='eyebrow'>YOUR COLLECTION</p>
      <h1>My Setlists</h1>
      <div className='collection-actions'><button className='btn' type='button' onClick={() => void create()} disabled={pending}>New setlist</button><span role='status'>{message}</span></div>
      {collection?.setlists.length === 0 && <div className='collection-empty'><h2>Start with a song.</h2><p>Create a setlist in this browser; account-saved setlists are not available yet.</p></div>}
      {collection && collection.setlists.length > 0 && <div className='collection-grid'>
        {collection.setlists.map(setlist => (
          <article className='collection-card' key={setlist.id}>
            <div className='collection-artwork' aria-hidden='true'><span>{String(setlist.items.length).padStart(2, '0')}<small>TRACKS</small></span></div>
            <div><h2>{setlist.title}</h2><p>{setlist.items.length} {setlist.items.length === 1 ? 'track' : 'tracks'} · updated {new Date(setlist.modifiedAt).toLocaleDateString()}</p>
              <div className='collection-card-actions'>
                <Link className='btn' href={`/builder/studio?id=${encodeURIComponent(setlist.id)}`}>Open</Link>
                <button type='button' className='secondary-button' onClick={() => void duplicate(setlist.id)} disabled={pending}>Duplicate</button>
                <button type='button' className='remove-button' onClick={() => void remove(setlist.id)} disabled={pending}>Remove</button>
              </div>
            </div>
          </article>
        ))}
      </div>}
    </main>
  )
}