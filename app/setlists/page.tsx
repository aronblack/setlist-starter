import Link from 'next/link'

export default function SetlistsPage() {
  return (
    <main className='collection-page container'>
      <p className='eyebrow'>YOUR COLLECTION</p>
      <h1>My Setlists</h1>
      <div className='collection-empty'>
        <h2>Start with a song.</h2>
        <p>Your Studio draft is saved on this device. Account-saved setlists are not available yet.</p>
        <Link className='btn' href='/builder/studio'>Open the studio</Link>
      </div>
    </main>
  )
}