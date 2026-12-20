import { setlistsUnavailable } from '@/lib/security/setlistContainment'

export const dynamic = 'force-dynamic'

// Restore item mutations only after enforcing both parent and item identity.
export const PATCH = setlistsUnavailable
export const DELETE = setlistsUnavailable
