'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { getSupabaseBrowser } from '@/lib/supabaseBrowser'

export default function AuthButton() {
  const [email, setEmail] = useState<string | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let mounted = true
    try {
      const supabase = getSupabaseBrowser()
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        if (mounted) setEmail(session?.user?.email ?? null)
      })

      void supabase.auth.getUser().then(({ data }) => {
        if (mounted) setEmail(data.user?.email ?? null)
      }).catch(() => {
        if (mounted) setEmail(null)
      })

      return () => {
        mounted = false
        subscription.unsubscribe()
      }
    } catch {
      // Anonymous browsing remains possible without configured authentication.
      return () => { mounted = false }
    }
  }, [])

  const signOut = async () => {
    try {
      const { error } = await getSupabaseBrowser().auth.signOut()
      if (error) setError(true)
      else window.location.reload()
    } catch {
      setError(true)
    }
  }

  if (!email) return <Link href='/login' className='btn'>Login</Link>
  return (
    <div className='row' style={{ gap: 8, alignItems: 'center' }}>
      <span style={{ opacity: 0.7, fontSize: 13 }}>{email}</span>
      <button className='btn' onClick={signOut}>Logout</button>
      {error && <span role='alert'>Unable to sign out. Please try again.</span>}
    </div>
  )
}
