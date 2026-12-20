import { setlistsUnavailable } from '@/lib/security/setlistContainment'

export const dynamic = 'force-dynamic'

// Never bypass RLS with a service-role client for ordinary setlist operations.
export const GET = setlistsUnavailable
export const POST = setlistsUnavailable
