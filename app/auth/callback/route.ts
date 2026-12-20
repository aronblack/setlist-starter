import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseUser } from '@/lib/supabaseServer'
import { safeAuthRedirect } from '@/lib/supabaseRedirect'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const code = url.searchParams.get('code')

  if (code) {
    try {
      const supabase = await getSupabaseUser()
      const { error } = await supabase.auth.exchangeCodeForSession(code)
      if (!error) return NextResponse.redirect(safeAuthRedirect(url.origin, url.searchParams.get('next')))
    } catch {
      // Fail closed; do not expose authentication errors or credentials.
    }
  }

  return NextResponse.redirect(new URL('/login?error=auth_callback', url.origin))
}
