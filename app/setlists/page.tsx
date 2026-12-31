'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createSetlist, duplicateSetlist, initializeCollection, removeSetlist, updateCollectionSetlist, type SavedSetlist, type SetlistCollection } from '@/lib/builder/collection'
import AlbumCover from '@/app/components/AlbumCover'
import ConcertProgramme from '@/app/components/ConcertProgramme'
import { durationSummary, queueFromDraft } from '@/lib/builder/draft'
import type { Draft } from '@/lib/builder/draft'
import { usePlaybackController, usePlaybackRuntimeStatus } from '@/app/components/PlaybackProvider'
import { savePlayerSetlistArtwork } from '@/lib/builder/player-artwork'

function makeId() { return crypto.randomUUID() }

export default function SetlistsPage() {
  const router = useRouter()
  const controller = usePlaybackController()
  const runtime = usePlaybackRuntimeStatus()
  const [programme, setProgramme] = useState<SavedSetlist | null>(null)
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
    if (!window.confirm('Remove this setlist? This cannot be undone on this device.')) return
    setPending(true)
    try { setCollection(await removeSetlist(window.localStorage, navigator.locks, id)); setMessage('Setlist removed') }
    catch { setMessage('Could not remove the setlist.') } finally { setPending(false) }
  }

  const rename = async (setlist: SavedSetlist) => {
    if (!navigator.locks) return
    const title = window.prompt('Setlist title', setlist.title)?.trim()
    if (!title || title === setlist.title || title.length > 500) return
    setPending(true)
    try { const next = await updateCollectionSetlist(window.localStorage, navigator.locks, setlist.id, { version: 1, title, items: setlist.items }); setCollection(next); setMessage('Setlist renamed') }
    catch { setMessage('Could not rename the setlist.') } finally { setPending(false) }
  }

  const play = async (setlist: SavedSetlist) => {
    if (runtime !== 'ready') return
    const draft: Draft = { version: 1, title: setlist.title, items: setlist.items }
    const queue = queueFromDraft(draft)
    if (!queue.length) { setMessage('This setlist has no identified tracks to play.'); return }
    try { savePlayerSetlistArtwork(window.localStorage, setlist.artwork); controller.replace(queue); await controller.play(); setMessage('Setlist loaded into the player') }
    catch { setMessage('The setlist could not be loaded into the player.') }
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
            <AlbumCover className='collection-artwork' title={setlist.title} artwork={setlist.artwork} label={`${setlist.title} album artwork`} />
            <div><h2>{setlist.title}</h2><p>{setlist.items.length} {setlist.items.length === 1 ? 'track' : 'tracks'} · {durationSummary(setlist.items)} · updated {new Date(setlist.modifiedAt).toLocaleDateString()}</p>
              <div className='collection-card-actions'>
                <button type='button' className='secondary-button' onClick={() => void play(setlist)} disabled={pending || runtime !== 'ready'}>Play</button>
                <Link className='btn' href={`/builder/studio?id=${encodeURIComponent(setlist.id)}`}>Open</Link>
                <button type='button' className='secondary-button' onClick={() => setProgramme(setlist)}>View Programme</button>
                <details className='collection-overflow'><summary aria-label={`More actions for ${setlist.title}`}>•••</summary><div><button type='button' onClick={() => void rename(setlist)}>Rename</button><button type='button' onClick={() => void duplicate(setlist.id)}>Duplicate</button><button type='button' onClick={() => void remove(setlist.id)}>Remove</button></div></details>
              </div>
            </div>
          </article>
        ))}
      </div>}
      {programme && <ConcertProgramme open={true} title={programme.title} artwork={programme.artwork} draft={{ version: 1, title: programme.title, items: programme.items }} onClose={() => setProgramme(null)} />}
    </main>
  )
}