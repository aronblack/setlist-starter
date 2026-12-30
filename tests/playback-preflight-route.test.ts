import { afterEach, describe, expect, it, vi } from 'vitest'
import { POST } from '../app/api/playback/consult/route'
import { descriptiveTrackIdentity } from '../lib/archive/item-service'
import { eligibleArchiveEntries } from '../lib/player/archive-queue'

afterEach(() => vi.unstubAllGlobals())

describe('parallel recording preflight through the consultation route', () => {
  it.each([
    ['malformed', 'sometimes'],
    ['null', null]
  ])('denies malformed item evidence through the route: %s', async (suffix, downloadable) => {
    const identifier = `route-original-${suffix}`
    const filename = 'original.mp3'
    const metadata = { metadata: { identifier, collection: ['GratefulDead'], access: 'public', 'access-restricted-item': false, downloadable }, files: [{ name: filename, source: 'original', private: 'false' }] }
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json(metadata)))
    const response = await POST(new Request('https://app.test/api/playback/consult', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recordingId: identifier, trackId: descriptiveTrackIdentity(JSON.stringify([identifier, filename])) })
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ authorization: 'deny', availability: 'unavailable' })
  })

  it('builds the queue without a preflight and resolves a selected track through the route', async () => {
    const identifier = 'parallel-preflight-recording'
    const files = Array.from({ length: 3 }, (_, index) => [
      { name: `track-${index}.flac`, source: 'original', private: 'true' },
      { name: `track-${index}.mp3`, source: 'derivative', original: `track-${index}.flac`, private: 'false' }
    ]).flat()
    const metadata = { metadata: { identifier, collection: ['GratefulDead', 'stream_only'], access: 'stream_only', 'access-restricted-item': false }, files }
    const tracks = Array.from({ length: 3 }, (_, index) => ({
      id: descriptiveTrackIdentity(JSON.stringify([identifier, `track-${index}.flac`])),
      title: `Track ${index}`, discNumber: null, trackNumber: index + 1, durationSeconds: null, order: index + 1
    }))
    let finishMetadata!: (response: Response) => void
    let routeCalls = 0
    let metadataCalls = 0
    vi.stubGlobal('fetch', vi.fn<typeof fetch>((input, init) => {
      if (String(input) === '/api/playback/consult') {
        routeCalls += 1
        return POST(new Request('https://app.test/api/playback/consult', init))
      }
      metadataCalls += 1
      return new Promise(resolve => { finishMetadata = resolve })
    }))

    let nextId = 0
    const checked = await eligibleArchiveEntries({ identifier, itemUrl: null }, tracks, new AbortController().signal, () => `entry-${nextId++}`)
    expect(checked.entries.map(entry => entry.trackId)).toEqual(tracks.map(track => track.id))
    expect(checked.excluded).toBe(0)
    expect(checked.truncated).toBe(false)
    expect(routeCalls).toBe(0)
    expect(metadataCalls).toBe(0)
    const response = POST(new Request('https://app.test/api/playback/consult', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recordingId: identifier, trackId: tracks[0].id })
    }))
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    finishMetadata(Response.json(metadata))
    expect(await (await response).json()).toMatchObject({ authorization: 'allow' })
    expect(metadataCalls).toBe(1)
  })
})