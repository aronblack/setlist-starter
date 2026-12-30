import type { PlaybackQueueEntry, PlaybackSourcePolicy, PlaybackSourceResolver } from './types'

export function isArchiveEntry(entry: PlaybackQueueEntry | undefined): boolean {
  return Boolean(entry && /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(entry.recordingId) &&
    /^archive-sha256:[a-f0-9]{64}$/.test(entry.trackId))
}

export const archiveSourcePolicy: PlaybackSourcePolicy = {
  isAuthorized(url, entry) {
    if (!isArchiveEntry(entry) || url.protocol !== 'https:' || url.host !== 'archive.org' ||
      url.username || url.password || url.port || url.search || url.hash) return false
    const prefix = `/download/${encodeURIComponent(entry.recordingId)}/`
    if (!url.pathname.startsWith(prefix)) return false
    const encodedFilename = url.pathname.slice(prefix.length)
    try {
      const filename = decodeURIComponent(encodedFilename)
      return filename.length > 0 && filename.length <= 255 && filename !== '.' && filename !== '..' &&
        !/[\\/\u0000-\u001f\u007f-\u009f?#%]/.test(filename) && /\.mp3$/i.test(filename) &&
        encodeURIComponent(filename) === encodedFilename
    } catch {
      return false
    }
  }
}

export const archiveSourceResolver: PlaybackSourceResolver = {
  async resolve(entry, signal) {
    if (!isArchiveEntry(entry)) throw new Error('Playback unavailable')
    const response = await fetch('/api/playback/consult', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recordingId: entry.recordingId, trackId: entry.trackId }),
      cache: 'no-store',
      signal
    })
    if (!response.ok || signal.aborted) throw new Error('Playback unavailable')
    const body: unknown = await response.json()
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('Playback unavailable')
    const result = body as Record<string, unknown>
    if (result.authorization === 'deny' && result.availability === 'unavailable') throw new Error('Playback unavailable')
    if (result.authorization !== 'allow' || typeof result.source !== 'object' || result.source === null ||
      Array.isArray(result.source)) throw new Error('Playback unavailable')
    const source = result.source as Record<string, unknown>
    if (Object.keys(source).length !== 1 || typeof source.url !== 'string' || source.url.length > 2048) throw new Error('Playback unavailable')
    let url: URL
    try { url = new URL(source.url) } catch { throw new Error('Playback unavailable') }
    if (url.href !== source.url || !archiveSourcePolicy.isAuthorized(url, entry)) throw new Error('Playback unavailable')
    return { url: url.href }
  }
}