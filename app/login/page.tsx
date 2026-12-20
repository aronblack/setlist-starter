'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { getSupabaseBrowser, isSupabaseConfigured } from '@/lib/supabaseBrowser'

function LoginForm() {
  const params = useSearchParams()
  const [email, setEmail] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const configured = isSupabaseConfigured()
  const callbackFailed = params.get('error') === 'auth_callback' && !msg && !pending

  // This runs only after the user initiates authentication, not at render time.
  const redirectTo = () => new URL('/auth/callback?next=/', window.location.origin).href

  const sendMagicLink = async () => {
    setMsg(null)
    setError(null)
    setPending(true)
    try {
      const { error } = await getSupabaseBrowser().auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: redirectTo() },
      })
      if (error) setError('Unable to send a magic link. Please try again.')
      else setMsg('Check your email for the login link.')
    } catch {
      setError('Authentication is currently unavailable.')
    } finally {
      setPending(false)
    }
  }

  const signInGitHub = async () => {
    setMsg(null)
    setError(null)
    setPending(true)
    try {
      const { error } = await getSupabaseBrowser().auth.signInWithOAuth({
        provider: 'github',
        options: { redirectTo: redirectTo() },
      })
      if (error) setError('Unable to continue with GitHub. Please try again.')
    } catch {
      setError('Authentication is currently unavailable.')
    } finally {
      setPending(false)
    }
  }

  return (
    <form className='card' style={{ padding: 12, maxWidth: 420 }} onSubmit={event => {
      event.preventDefault()
      if (configured && !pending) void sendMagicLink()
    }}>
      <label htmlFor='login-email'>Email</label>
      <input
        id='login-email'
        type='email'
        autoComplete='email'
        required
        value={email}
        onChange={e => setEmail(e.target.value)}
        placeholder='you@example.com'
        disabled={!configured || pending}
      />
      <div className='row' style={{ marginTop: 8, gap: 8, flexWrap: 'wrap' }}>
        <button className='btn' type='submit' disabled={!configured || pending || !email.trim()}>Send magic link</button>
        <button className='btn' type='button' onClick={signInGitHub} disabled={!configured || pending}>Continue with GitHub</button>
      </div>
      {!configured && <p role='status'>Authentication is not configured.</p>}
      {msg && <p role='status'>{msg}</p>}
      {(error || callbackFailed) && <p role='alert'>{error || 'Unable to complete sign in. Please try again.'}</p>}
    </form>
  )
}

export default function LoginPage() {
  return (
    <main className='container'>
      <h1>Login</h1>
      <Suspense fallback={<p role='status'>Loading login…</p>}>
        <LoginForm />
      </Suspense>
    </main>
  )
}
