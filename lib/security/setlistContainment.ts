/**
 * Phase 0 containment for database-backed setlists. Do not access Supabase
 * until the authorization migration and cookie-based sessions are verified.
 */
export function setlistsUnavailable(): Response {
  return Response.json(
    {
      error: 'Saved setlists are temporarily unavailable while account and privacy protections are being verified. Local drafts are unaffected.',
      code: 'SETLIST_STORAGE_UNAVAILABLE',
    },
    {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    }
  )
}
