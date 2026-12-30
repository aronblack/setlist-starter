import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import cornellCapture from './fixtures/archive/archive-cornell.compact.json'
import cornellFormatted from './fixtures/archive/archive-cornell.formatted.json'
import soundboardCapture from './fixtures/archive/archive-soundboard.compact.json'
import { getArchiveItem } from '../lib/archive/item-service'
import { normalizeArchiveRecording } from '../lib/archive/normalize'
import { archiveTrackForDraft } from '../lib/builder/archive-track'
import { emptyDraft, loadDraft, queueFromDraft, updateSynchronizedDraft } from '../lib/builder/draft'
import { PlaybackEngine } from '../lib/player/engine'
import type { PlaybackMediaPort } from '../lib/player/types'
import AddStudioTrack from '../app/components/AddStudioTrack'

const cornellIdentifier = 'gd1977-05-08.137572.mtx-2aud.dusborne.flac16'
const soundboardIdentifier = 'gd66-10-07.sbd.unknown.14102.sbeok.shnf'

function stubFetch(result: Response | (() => Promise<Response>)) {
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
    typeof result === 'function' ? result() : result.clone()
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('getArchiveItem', () => {
  it('does not project private-only original metadata onto a public derivative', async () => {
    stubFetch(jsonResponse({ metadata: { title: 'Public recording' }, files: [
      { name: 'secret.flac', source: 'original', private: 'true', title: 'Private title', track: '42' },
      { name: 'public.mp3', source: 'derivative', original: 'secret.flac' }
    ] }))
    const result = await getArchiveItem('identity-test', { includeTrackIds: true })
    if (!result.ok) throw new Error('Expected recording')
    expect(result.tracks).toHaveLength(1)
    expect(result.tracks[0]).toMatchObject({ title: null, trackNumber: null })
    expect(result.tracks[0].id).toMatch(/^archive-sha256:[a-f0-9]{64}$/)
    expect(JSON.stringify(result)).not.toContain('Private title')
  })

  it('removes URL tokens from public descriptions without changing ordinary titles or the item link', async () => {
    stubFetch(jsonResponse({ metadata: {
      title: 'Normal recording', artist: 'See https://secret.test/token', venue: 'www.secret.test/venue',
      source: 'ftp://secret.test/audio', location: 'blob:private-data', attribution: 'Normal attribution'
    }, files: [
      { name: 'one.mp3', source: 'original', title: 'Normal title', track: '1' },
      { name: 'two.mp3', source: 'original', title: 'Link https://secret.test/audio', track: '2' }
    ] }))
    const result = await getArchiveItem('identity-test', { includeTrackIds: true })
    if (!result.ok) throw new Error('Expected recording')
    expect(result.recording).toMatchObject({ title: 'Normal recording', artist: 'See', venue: null, location: null, source: null, attribution: 'Normal attribution', itemUrl: 'https://archive.org/details/identity-test' })
    expect(result.tracks.map(track => track.title)).toEqual(['Normal title', 'Link'])
    expect(result.tracks.every(track => /^archive-sha256:/.test(track.id ?? ''))).toBe(true)
    expect(JSON.stringify(result)).not.toContain('secret.test')
  })

  it('sanitizes punctuation-adjacent URLs and arrays without exposing URL content', async () => {
    stubFetch(jsonResponse({ metadata: {
      title: ['Concert (//user:password@example.test/notes?token=secret)', 'Ignored'],
      artist: ['https://example.test/artist?token=secret'],
      date: '1977-05-08', venue: 'Barton Hall',
      location: 'Ithaca (https://example.test/location?token=secret)',
      source: 'Soundboard [ftp://user:password@example.test/source?token=secret]',
      attribution: 'Taper ( //example.test/credits?token=secret )'
    }, files: [
      { name: 'one.mp3', title: 'Dark Star (https://example.test/notes?token=secret)', track: '1' },
      { name: 'two.mp3', title: 'Morning Dew(//user:password@example.test/audio.mp3?token=secret)', track: '2' },
      { name: 'three.mp3', title: '(//example.test/only.mp3?token=secret)', track: '3' },
      { name: 'four.mp3', title: ['Song [data:audio/private?token=secret]', 'Ignored'], track: '4' },
      { name: 'five.mp3', title: ' ( https://example.test/only?token=secret ) ', track: '5' },
      { name: 'six.mp3', title: 'Dark Star (//example.test/notes?token=secret)', track: '6' },
      { name: 'seven.mp3', title: 'user@example.test@//example.test/private?token=secret', track: '7' },
      { name: 'eight.mp3', title: `Title ${'('.repeat(20000)}x https://example.test/notes`, track: '8' },
      { name: 'nine.mp3', title: 'example.test//private.mp3?token=secret', track: '9' },
      { name: 'ten.mp3', title: '( -- )', track: '10' }
    ] }))
    const result = await getArchiveItem('identity-test', { includeTrackIds: true })
    if (!result.ok) throw new Error('Expected recording')
    expect(result.recording).toMatchObject({ title: 'Concert', artist: null, date: '1977-05-08', venue: 'Barton Hall', location: 'Ithaca', source: 'Soundboard', attribution: 'Taper' })
    expect(result.tracks.map(track => track.title)).toEqual(['Dark Star', 'Morning Dew', null, 'Song', null, 'Dark Star', null, `Title ${'('.repeat(20000)}x`, null, null])
    expect(archiveTrackForDraft(result.recording, result.tracks[0]).identity?.title).toBe('Dark Star')
    expect(archiveTrackForDraft(result.recording, result.tracks[2]).identity).toBeNull()
    expect(JSON.stringify(result)).not.toMatch(/example\.test|password|token=|only\.mp3|audio\.mp3|private\?/i)
  })

  it('preserves colon-separated titles through Studio while sanitizing URL evidence', async () => {
    stubFetch(jsonResponse({ metadata: { title: 'Set:One', venue: 'metadata:verified' }, files: [
      { name: 'one.mp3', title: 'Drums:Space', track: '1' },
      { name: 'two.mp3', title: 'Jam(custom+audio://example.test/secret)', track: '2' },
      { name: 'three.mp3', title: 'Song(//example.test/private)', track: '3' },
      { name: 'four.mp3', title: 'Set [JaVaScRiPt:alert-secret]', track: '4' },
      { name: 'five.mp3', title: 'Encore:Finale', track: '5' },
      { name: 'six.mp3', title: `${'A'.repeat(20000)}:Finale`, track: '6' },
      { name: 'seven.mp3', title: 'Data:', track: '7' }
    ] }))
    const result = await getArchiveItem('identity-test', { includeTrackIds: true })
    if (!result.ok) throw new Error('Expected recording')
    expect(result.recording).toMatchObject({ title: 'Set:One', venue: 'metadata:verified' })
    expect(result.tracks.map(track => track.title)).toEqual(['Drums:Space', 'Jam', 'Song', 'Set', 'Encore:Finale', `${'A'.repeat(20000)}:Finale`, 'Data:'])
    expect(JSON.stringify(result)).not.toMatch(/example\.test|alert-secret|private/)

    const converted = archiveTrackForDraft(result.recording, result.tracks[0])
    expect(converted.identity?.title).toBe('Drums:Space')
    expect(renderToStaticMarkup(createElement(AddStudioTrack, { track: converted, title: 'Drums:Space' }))).not.toContain('disabled=""')
    if (!converted.identity) throw new Error('Expected addable track')
    const identity = converted.identity
    const values = new Map<string, string>()
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
    const locks = { request: async <T>(_name: string, callback: () => T | PromiseLike<T>): Promise<T> => callback() }
    await updateSynchronizedDraft(storage, locks, () => 'unused', draft => ({
      ...draft, items: [...draft.items, { id: 'entry', section: 'Set One', title: identity.title, segue: false, identity, legacy: false }]
    }))
    expect(loadDraft(storage, () => 'unused').draft.items[0]).toMatchObject({ title: 'Drums:Space', identity: { title: 'Drums:Space' } })
  })

  it('assigns consecutive public order after filtering without changing normalized ordering', async () => {
    const payload = { metadata: { title: 'Test' }, files: [
      { name: 'private.mp3', title: 'Private', track: '1', private: 'true' },
      { name: 'first.mp3', title: 'First', track: '2' },
      { name: 'unsupported.wav', title: 'Unsupported', track: '3' },
      { name: 'second.mp3', title: 'Second', track: '4' }
    ] }
    const normalized = normalizeArchiveRecording('identity-test', payload)
    expect(normalized.tracks.map(track => track.order)).toEqual([1, 2, 3, 4])
    stubFetch(jsonResponse(payload))
    const result = await getArchiveItem('identity-test')
    if (!result.ok) throw new Error('Expected recording')
    expect(result.tracks.map(track => [track.title, track.order])).toEqual([['First', 1], ['Second', 2]])
    expect(JSON.stringify(result)).not.toMatch(/Private|private\.mp3|unsupported\.wav/)
  })

  it('exposes opaque identities only when requested', async () => {
    const payload = {
      metadata: { title: 'Test recording' },
      files: [
        { name: 'public.mp3', source: 'original', title: 'Public', track: '1' },
        { name: 'private-original.flac', source: 'original', title: 'Private source', track: '2', private: 'true' },
        { name: 'public-derivative.mp3', source: 'derivative', original: 'private-original.flac', title: 'Private source', track: '2' }
      ]
    }
    stubFetch(jsonResponse(payload))
    const result = await getArchiveItem('identity-test', { includeTrackIds: true })
    if (!result.ok) throw new Error('Expected recording')
    const publicTrack = result.tracks.find(track => track.title === 'Public')
    const privateTrack = result.tracks.find(track => track.title === 'Private source')
    expect(publicTrack?.id).toMatch(/^archive-sha256:[a-f0-9]{64}$/)
    if (!publicTrack?.id) throw new Error('Expected normalized track identity')
    const queue = queueFromDraft({ ...emptyDraft(), items: [{
      id: 'entry', section: 'Set One', title: 'Public', segue: false, legacy: false,
      identity: { recordingId: result.recording.identifier, trackId: publicTrack.id, title: 'Public', date: null, venue: null, durationSeconds: null, sourceType: null }
    }] })
    expect(queue[0].trackId).toBe(publicTrack.id)
    expect(queue[0]).not.toHaveProperty('url')
    expect(privateTrack).toBeDefined()
    expect(privateTrack?.id).toMatch(/^archive-sha256:[a-f0-9]{64}$/)
    expect(JSON.stringify(privateTrack)).not.toContain('private-original.flac')
    const defaultResult = await getArchiveItem('identity-test')
    if (!defaultResult.ok) throw new Error('Expected recording')
    expect(defaultResult.tracks.every(track => !('id' in track))).toBe(true)
  })

  it('adds every track from the full formatted Cornell capture through the show conversion', async () => {
    stubFetch(jsonResponse(cornellFormatted))
    const result = await getArchiveItem(cornellIdentifier, { includeTrackIds: true })
    if (!result.ok) throw new Error('Expected Cornell recording')
    expect(result.recording.source!.length).toBeGreaterThan(500)
    const values = new Map<string, string>()
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
    const locks = { request: async <T>(_name: string, callback: () => T | PromiseLike<T>): Promise<T> => callback() }
    let draft = emptyDraft()
    for (const [index, track] of result.tracks.entries()) {
      const converted = archiveTrackForDraft(result.recording, track)
      expect(converted.error).toBeNull()
      if (!converted.identity) throw new Error('Expected addable track')
      const identity = converted.identity
      draft = await updateSynchronizedDraft(storage, locks, () => 'unused', current => ({
        ...current, items: [...current.items, { id: `entry-${index}`, section: 'Set One', title: identity.title, segue: false, identity, legacy: false }]
      }))
    }
    expect(draft.items).toHaveLength(22)
    const queue = queueFromDraft(draft)
    expect(queue).toHaveLength(22)
    expect(result.recording.identifier).toBe(cornellIdentifier)
    expect(result.tracks).toHaveLength(22)
    expect(result.tracks.every(track => /^archive-sha256:[a-f0-9]{64}$/.test(track.id ?? ''))).toBe(true)
    expect(queue.every(entry => entry.recordingId === cornellIdentifier)).toBe(true)
    expect(queue.every(entry => /^archive-sha256:[a-f0-9]{64}$/.test(entry.trackId))).toBe(true)
    expect(queue.every(entry => entry.sourceType === null)).toBe(true)
    for (const entry of queue) {
      expect(Object.keys(entry).sort()).toEqual(['date', 'durationSeconds', 'entryId', 'recordingId', 'sourceType', 'title', 'trackId', 'venue'])
    }
    const serialized = JSON.stringify(queue)
    expect(serialized).not.toMatch(/(?:[a-z][a-z0-9+.-]*:)?\/\/|(?:blob|data):/i)
    for (const file of cornellFormatted.files) {
      if (file.name) expect(serialized).not.toContain(file.name)
      if ('original' in file && file.original) expect(serialized).not.toContain(file.original)
    }
  })

  it('omits invalid optional fields and reports invalid titles before adding', () => {
    const recording = { identifier: 'recording', itemUrl: null, date: 'https://example.test/date', venue: 'v'.repeat(501), source: 'https://example.test/source' }
    const track = { id: 'opaque', title: 'Track', discNumber: null, trackNumber: 1, durationSeconds: 100000, order: 1 }
    const converted = archiveTrackForDraft(recording, track)
    expect(converted.identity).toMatchObject({ date: null, venue: null, sourceType: null, durationSeconds: null })
    for (const title of [null, '', ' ', 'x'.repeat(501), 'https://example.test/title']) {
      expect(archiveTrackForDraft(recording, { ...track, title })).toEqual({ identity: null, error: 'This track cannot be added because its title is missing or invalid.' })
    }
    expect(archiveTrackForDraft({ ...recording, identifier: 'https://example.test' }, track).error).toMatch(/recording identity/)
  })

  it('never exposes filenames for malformed privacy, missing references, or duplicate originals', async () => {
    const payload = { metadata: { title: 'Test' }, files: [
      { name: 'secret.flac', source: 'original', title: 'Secret', track: '1', private: 'yes' },
      { name: 'public.mp3', source: 'derivative', original: 'secret.flac', title: 'Secret', track: '1' },
      { name: 'missing.mp3', source: 'derivative', original: 'unknown-secret.flac', title: 'Missing', track: '2' },
      { name: 'duplicate.flac', source: 'original', private: 'false', title: 'First', track: '3' },
      { name: 'duplicate.flac', source: 'original', private: 'yes', title: 'Second', track: '4' },
      { name: 'ambiguous.mp3', source: 'derivative', original: 'duplicate.flac', title: 'Ambiguous', track: '5' }
    ] }
    const normalized = normalizeArchiveRecording('identity-test', payload)
    expect(normalized.tracks.find(track => track.title === 'Secret')?.originalFilePrivate).toBe(true)
    stubFetch(jsonResponse(payload))
    const result = await getArchiveItem('identity-test', { includeTrackIds: true })
    if (!result.ok) throw new Error('Expected recording')
    expect(result.tracks.length).toBeGreaterThan(0)
    expect(result.tracks.every(track => !track.id || /^archive-sha256:[a-f0-9]{64}$/.test(track.id))).toBe(true)
    expect(JSON.stringify(result.tracks)).not.toMatch(/secret\.flac|duplicate\.flac|unknown-secret|\.mp3/i)
  })

  it('provides stable opaque Cornell identities independent of metadata ordering', async () => {
    stubFetch(jsonResponse(cornellCapture))
    const first = await getArchiveItem(cornellIdentifier, { includeTrackIds: true })
    stubFetch(jsonResponse({ ...cornellCapture, files: [...cornellCapture.files].reverse() }))
    const second = await getArchiveItem(cornellIdentifier, { includeTrackIds: true })
    if (!first.ok || !second.ok) throw new Error('Expected Cornell recording')
    expect(first.tracks).toHaveLength(22)
    expect(first.tracks.map(track => track.id)).toEqual(second.tracks.map(track => track.id))
    expect(new Set(first.tracks.map(track => track.id)).size).toBe(22)
    expect(first.tracks.every(track => !!track.id && track.id.length <= 500 && !/https?:\/\//i.test(track.id))).toBe(true)
    expect(JSON.stringify(first.tracks)).not.toMatch(/gd77-05-08s1t01|\.flac|\.mp3/i)
    const track = first.tracks[0]
    if (!track.id || !track.title) throw new Error('Expected descriptive identity')
    const queue = queueFromDraft({ ...emptyDraft(), items: [{
      id: 'cornell-entry', section: 'Set One', title: track.title, segue: false, legacy: false,
      identity: { recordingId: cornellIdentifier, trackId: track.id, title: track.title, date: null, venue: null, durationSeconds: track.durationSeconds, sourceType: null }
    }] })
    let sources = 0
    const media: PlaybackMediaPort = {
      setSource(source) { if (source) sources += 1 },
      async play() {}, pause() {}, seek() {}, setVolume() {}, setMuted() {}
    }
    const engine = new PlaybackEngine({ media })
    engine.replace(queue)
    await engine.play()
    expect(engine.getState().status).toBe('error')
    expect(sources).toBe(0)
  })

  it('hashes ambiguous private lineage and oversized or URL-bearing normalized identities', async () => {
    const payload = {
      metadata: { title: 'Test' },
      files: [
        { name: 'secret.flac', source: 'original', title: 'First', track: '1', private: 'true' },
        { name: 'secret.flac', source: 'original', title: 'Second', track: '2', private: 'true' },
        { name: 'derivative.mp3', source: 'derivative', original: 'secret.flac', title: 'Ambiguous' },
        { name: `${'a'.repeat(490)}.mp3`, source: 'original', title: 'Long' },
        { name: 'url.mp3', title: 'https://example.test/hidden', track: '4' }
      ]
    }
    stubFetch(jsonResponse(payload))
    const result = await getArchiveItem('identity-test', { includeTrackIds: true })
    if (!result.ok) throw new Error('Expected recording')
    for (const track of result.tracks) expect(track.id).toMatch(/^archive-sha256:[a-f0-9]{64}$/)
    expect(new Set(result.tracks.map(track => track.id)).size).toBe(result.tracks.length)
    expect(JSON.stringify(result.tracks.map(track => track.id))).not.toMatch(/secret\.flac|https?:|\.mp3/i)
  })

  it('withholds duplicate normalized identities rather than conflating descriptions', async () => {
    stubFetch(jsonResponse({ metadata: { title: 'Test' }, files: [
      { name: 'same.mp3', source: 'original', title: 'Track', track: '1', creator: 'First' },
      { name: 'same.mp3', source: 'original', title: 'Track', track: '1', creator: 'Second' }
    ] }))
    const result = await getArchiveItem('identity-test', { includeTrackIds: true })
    if (!result.ok) throw new Error('Expected recording')
    expect(result.tracks).toHaveLength(2)
    expect(result.tracks.every(track => track.id === undefined)).toBe(true)
  })

  it('projects Cornell as 22 ordered logical descriptions without source file details', async () => {
    const fetchMock = stubFetch(jsonResponse(cornellCapture))
    const result = await getArchiveItem(cornellIdentifier)

    expect(result).toMatchObject({
      ok: true,
      recording: {
        identifier: cornellIdentifier,
        title: 'Grateful Dead Live at Barton Hall on 1977-05-08',
        itemUrl: `https://archive.org/details/${cornellIdentifier}`
      },
      availability: 'stream_only'
    })
    if (!result.ok) throw new Error('Expected the Cornell recording to be returned')
    expect(result.tracks).toHaveLength(22)
    expect(result.tracks[0]).toEqual({
      title: 'Tuning',
      discNumber: null,
      trackNumber: 1,
      durationSeconds: 40,
      order: 1
    })
    expect(result.tracks.map(track => track.order)).toEqual(Array.from({ length: 22 }, (_, index) => index + 1))
    expect(fetchMock.mock.calls[0][1]?.cache).toBe('no-store')
    expect(JSON.stringify(result)).not.toMatch(/filename|format|playback|download|gd77-05-08s1t01/)
  })

  it('shows descriptions from the public metadata response for the stream-only soundboard fixture', async () => {
    const fetchMock = stubFetch(jsonResponse(soundboardCapture))
    const result = await getArchiveItem(soundboardIdentifier)

    expect(result).toMatchObject({ ok: true, recording: { identifier: soundboardIdentifier }, availability: 'stream_only' })
    if (!result.ok) throw new Error('Expected recording')
    expect(result.tracks).toHaveLength(3)
    expect(result.tracks[0].title).toBe('Cream Puff War')
    expect(JSON.stringify(result.tracks)).not.toMatch(/\.shn|\.mp3|\.ogg/i)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it.each([
    { private: true },
    { 'access-restricted': false },
    { stream_only: false },
    { downloadable: true },
    { is_dark: true }
  ])('does not expose restricted descriptions with additional access evidence %j', async evidence => {
    stubFetch(jsonResponse({ ...soundboardCapture, metadata: { ...soundboardCapture.metadata, ...evidence } }))
    const result = await getArchiveItem(soundboardIdentifier)
    expect(result).toMatchObject({ ok: true, tracks: [] })
    if (!result.ok) throw new Error('Expected recording')
    expect(result.recording.title).toBeUndefined()
  })

  it.each([
    ['restricted', { access_status: 'restricted' }, 'restricted'],
    ['private', { access_status: 'private' }, 'restricted'],
    ['ambiguous', { access_status: 'ambiguous' }, 'ambiguous'],
    ['malformed item restriction', { access_status: 'public', 'access-restricted-item': 'yes' }, 'ambiguous'],
    ['malformed item restriction with restricted status', { access_status: 'restricted', 'access-restricted-item': 'yes' }, 'restricted'],
    ['unavailable', { access_status: 'unavailable' }, 'unavailable']
  ] as const)('redacts %s metadata and track descriptions', async (_label, access, availability) => {
    stubFetch(jsonResponse({
      metadata: { title: 'Sensitive title', venue: 'Sensitive venue', ...access },
      files: [{ name: 'sensitive-track.mp3', title: 'Sensitive track', track: '1' }]
    }))
    const result = await getArchiveItem('restricted-item')

    expect(result).toEqual({
      ok: true,
      recording: {
        identifier: 'restricted-item',
        itemUrl: 'https://archive.org/details/restricted-item'
      },
      availability,
      tracks: []
    })
  })

  it('keeps explicitly unrestricted public descriptions unverified for playback', async () => {
    stubFetch(jsonResponse({
      metadata: { title: 'Public title', access_status: 'public', 'access-restricted-item': 'false' },
      files: [{ name: 'track.mp3', title: 'Public track' }]
    }))
    const result = await getArchiveItem('public-item')
    expect(result).toMatchObject({ ok: true, recording: { title: 'Public title' }, availability: 'unverified', tracks: [{ title: 'Public track' }] })
  })

  it('treats missing records as not found and rejects invalid identifiers before fetching', async () => {
    const fetchMock = stubFetch(jsonResponse({ metadata: { access_status: 'missing' } }))
    expect(await getArchiveItem(null)).toMatchObject({ ok: false, status: 400, code: 'missing_id' })
    expect(await getArchiveItem('../metadata')).toMatchObject({ ok: false, status: 400, code: 'invalid_id' })
    expect(await getArchiveItem('missing-item')).toMatchObject({ ok: false, status: 404, code: 'not_found' })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('returns no compatible audio as a distinct non-playable state', async () => {
    stubFetch(jsonResponse({ metadata: { title: 'Metadata only' }, files: [{ name: 'track.wav' }] }))
    const result = await getArchiveItem('metadata-only')

    expect(result).toMatchObject({ ok: true, availability: 'no_compatible_audio', tracks: [] })
  })

  it.each([
    ['malformed JSON', () => new Response('{', { status: 200 }), 502, 'invalid_archive_response'],
    ['malformed envelope', () => jsonResponse({ files: [] }), 502, 'invalid_archive_response'],
    ['upstream denial', () => jsonResponse({ error: 'forbidden' }, 403), 502, 'invalid_archive_response'],
    ['upstream missing', () => jsonResponse({ error: 'missing' }, 404), 404, 'not_found'],
    ['rate limiting', () => new Response('{}', { status: 429, headers: { 'retry-after': '10' } }), 503, 'archive_unavailable'],
    ['upstream outage', () => new Response('{}', { status: 503, headers: { 'retry-after': '10' } }), 503, 'archive_unavailable']
  ])('sanitizes %s errors', async (_label, makeResponse, status, code) => {
    stubFetch(async () => makeResponse())
    expect(await getArchiveItem('failure-item')).toMatchObject({ ok: false, status, code })
  })

  it('maps a timeout to 504 without exposing exception details', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const pending = getArchiveItem('slow-item')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await pending).toEqual({
      ok: false,
      status: 504,
      code: 'archive_timeout',
      message: 'The Archive request timed out'
    })
  })
})