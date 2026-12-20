export function safeAuthRedirect(origin: string, next: string | null) {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) {
    return new URL('/', origin)
  }

  try {
    const target = new URL(next, origin)
    return target.origin === origin ? target : new URL('/', origin)
  } catch {
    return new URL('/', origin)
  }
}
