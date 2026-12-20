import { describe, expect, it } from 'vitest'
import { safeAuthRedirect } from '../lib/supabaseRedirect'

const origin = 'https://setlist.example'

describe('authentication callback redirect', () => {
  it.each(['/profile', '/builder/new?from=login', '/explore#search'])('allows local path %s', path => {
    expect(safeAuthRedirect(origin, path).href).toBe(origin + path)
  })

  it.each([null, '', 'https://other.example', '//other.example', '/\\other.example', '/\t/other.example', 'javascript:alert(1)'])(
    'rejects invalid or external redirect %s',
    path => expect(safeAuthRedirect(origin, path).href).toBe(origin + '/'),
  )
})
