'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { getSupabaseBrowser, isSupabaseConfigured } from '@/lib/supabaseBrowser'

type ProfileState =
  | { status: 'loading' | 'anonymous' | 'error' }
  | { status: 'authenticated', email: string }

export default function ProfilePage() {
  const [profile, setProfile] = useState<ProfileState>({ status: 'loading' })
  const configured = isSupabaseConfigured()

  useEffect(() => {
    let mounted = true
    if (!configured) return

    void Promise.resolve().then(() => getSupabaseBrowser().auth.getUser()).then(({ data, error }) => {
      if (!mounted) return
      if (data.user) setProfile({ status: 'authenticated', email: data.user.email ?? 'Signed in' })
      else if (error && error.name !== 'AuthSessionMissingError') setProfile({ status: 'error' })
      else setProfile({ status: 'anonymous' })
    }).catch(() => {
      if (mounted) setProfile({ status: 'error' })
    })

    return () => { mounted = false }
  }, [configured])

  return (
    <main className='container'>
      <h1>Profile</h1>
      <div className='card' style={{ padding: 12, maxWidth: 480 }}>
        {!configured && <p role='status'>Authentication is not configured.</p>}
        {configured && profile.status === 'loading' && <p role='status'>Loading profile…</p>}
        {configured && profile.status === 'error' && <p role='alert'>Unable to load profile.</p>}
        {configured && profile.status === 'anonymous' && <Link href='/login'>Sign in to view your profile</Link>}
        {configured && profile.status === 'authenticated' && (
          <>
            <div style={{ fontSize: 12, opacity: 0.7 }}>Signed in as</div>
            <div style={{ fontWeight: 600 }}>{profile.email}</div>
          </>
        )}
      </div>
    </main>
  )
}
