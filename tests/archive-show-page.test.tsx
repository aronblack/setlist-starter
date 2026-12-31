import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import cornellCapture from './fixtures/archive/archive-cornell.compact.json'
import soundboardCapture from './fixtures/archive/archive-soundboard.compact.json'
import audience1988Capture from './fixtures/archive/archive-1988-candyman.compact.json'
import ShowPage from '../app/shows/[year]/[date]/[identifier]/page'
import Loading from '../app/shows/[year]/[date]/[identifier]/loading'

vi.mock('../app/components/PlaybackProvider', () => ({
  usePlaybackController: () => ({}),
  usePlaybackRuntimeStatus: () => 'ready'
}))

const cornellIdentifier = 'gd1977-05-08.137572.mtx-2aud.dusborne.flac16'
const soundboardIdentifier = 'gd66-10-07.sbd.unknown.14102.sbeok.shnf'

function stubFetch(payload: unknown) {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })))
}

async function render(identifier: string) {
  const page = await ShowPage({
    params: Promise.resolve({ year: '1977', date: '1977-05-08', identifier })
  })
  return renderToStaticMarkup(page)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Archive show page', () => {
  it('initializes recording styles and renders a minimal recording', async () => {
    stubFetch({
      metadata: { title: 'Grateful Dead Live at Test Hall' },
      files: []
    })
    const html = await render('style-initialization-check')

    expect(html).toContain('Grateful Dead Live at Test Hall')
    expect(html).toContain('Recording info')
  })

  it('renders concert details, stream-only status, and click-driven playback controls', async () => {
    stubFetch(cornellCapture)
    const html = await render(cornellIdentifier)

    expect(html).toMatch(/<h1[^>]*>Grateful Dead Live at Barton Hall on 1977-05-08<\/h1>/)
    expect(html).toContain('Stream-only status')
    expect(html).toContain('Playback availability is confirmed only when the player starts.')
    expect(html).toContain('<details')
    expect(html).toMatch(/<summary[^>]*>Recording info<\/summary>/)
    expect(html).toContain('Archive item identifier')
    expect(html).toContain('<ol')
    expect(html).toContain('Minglewood Blues')
    expect(html).toContain('Morning Dew')
    expect(html).toContain('aria-label="Add Minglewood Blues to setlist"')
    expect(html).toContain('aria-label="Play Minglewood Blues"')
    expect(html).toContain('aria-label="Play all tracks"')
    expect(html).toContain('aria-label="Add Minglewood Blues to queue"')
    expect(html).toContain('Queue')
    expect(html).toContain('Add to setlist')
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
    expect((html.match(/<li/g) ?? []).length).toBe(22)
    expect(html).not.toContain('<dt>Date</dt>')
    expect(html).toContain('https://archive.org/details/gd1977-05-08.137572.mtx-2aud.dusborne.flac16')
    expect(html).not.toMatch(/<audio|<iframe|archive\.org\/download|Add to Builder|selectedFormat|gd77-05-08s1t01/)
  })

  it('formats supplied concert context and duration without implying listening access', async () => {
    stubFetch({
      metadata: {
        title: 'Grateful Dead Live at the Old Renaissance Faire Grounds',
        date: '1972-08-27',
        venue: 'Old Renaissance Faire Grounds',
        location: 'Veneta, Oregon'
      },
      files: [{
        name: 'track-01.mp3',
        title: 'Dark Star',
        track: '1',
        length: '3605'
      }]
    })
    const html = await render('explicit-recording-metadata')

    expect(html).toContain('August 27, 1972')
    expect(html).toContain('Old Renaissance Faire Grounds')
    expect(html).toContain('Veneta, Oregon')
    expect(html).toContain('1:00:05')
    expect(html).toContain('aria-label="Add Dark Star to setlist"')
    expect(html).toContain('Access not verified')
    expect(html).toContain('Listening availability and recording rights have not been verified.')
  })

  it('displays a cleaned track title and retains actionable playback controls', async () => {
    stubFetch(audience1988Capture)
    const html = await render(audience1988Capture.metadata.identifier)
    expect(html).toContain('aria-label="Play Candyman"')
    expect(html).toContain('aria-label="Add Candyman to setlist"')
    expect(html).not.toContain('gd88-03-16 t05 Candyman')
  })

  it('cleans numbered prefixes without stripping a numeric song title', async () => {
    stubFetch({
      metadata: { title: 'Recording' },
      files: [
        { name: 'first.mp3', source: 'original', title: '01 - Dark Star', track: '1' },
        { name: 'second.mp3', source: 'original', title: '1969', track: '2' }
      ]
    })
    const html = await render('numbered-titles')
    expect(html).toContain('aria-label="Play Dark Star"')
    expect(html).toContain('aria-label="Play 1969"')
  })

  it('renders descriptions for the public stream-only soundboard metadata', async () => {
    stubFetch(soundboardCapture)
    const html = await render(soundboardIdentifier)

    expect(html).not.toContain('Recording details withheld')
    expect(html).toContain('Stream-only status')
    expect(html).toMatch(/<summary[^>]*>Recording info<\/summary>/)
    expect(html).toContain('Cream Puff War')
    expect(html).toContain('<ol')
  })

  it('withholds descriptions when item restriction evidence is malformed', async () => {
    stubFetch({
      metadata: { title: 'Sensitive title', venue: 'Sensitive venue', access_status: 'public', 'access-restricted-item': 'yes' },
      files: [{ name: 'track.mp3', title: 'Sensitive track' }]
    })
    const html = await render('malformed-restriction')

    expect(html).toContain('Recording details withheld')
    expect(html).toContain('does not establish access status')
    expect(html).not.toContain('Sensitive title')
    expect(html).not.toContain('Sensitive venue')
    expect(html).not.toContain('Sensitive track')
    expect(html).not.toContain('<ol')
  })

  it('explains why a track with an invalid title cannot be added', async () => {
    stubFetch({ metadata: { title: 'Test' }, files: [{ name: 'track.mp3', source: 'original', title: 'https://example.test/invalid', track: '1' }] })
    const html = await render('invalid-title')
    expect(html).toContain('This track cannot be added because its title is missing or invalid.')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>/)
  })

  it('renders sanitized titles as addable and URL-only titles as unavailable in public order', async () => {
    stubFetch({ metadata: { title: 'Concert (//example.test/notes?token=secret)', venue: 'Barton Hall' }, files: [
      { name: 'private.mp3', title: 'Private', track: '1', private: 'true' },
      { name: 'first.mp3', title: 'Dark Star (https://example.test/notes?token=secret)', track: '2' },
      { name: 'second.mp3', title: '(//user:password@example.test/audio.mp3?token=secret)', track: '3' }
    ] })
    const html = await render('sanitized-show')
    expect(html).toContain('Concert')
    expect(html).toContain('Barton Hall')
    expect(html).toContain('aria-label="Add Dark Star to setlist"')
    expect(html).toContain('Title not listed')
    expect(html).toContain('This track cannot be added because its title is missing or invalid.')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>/)
    expect(html).toContain('>01<')
    expect(html).toContain('>02<')
    expect(html).not.toMatch(/example\.test|password|token=|audio\.mp3|private\.mp3|<audio|archive\.org\/download/i)
  })

  it('shows an honest empty-list state without an embedded player', async () => {
    stubFetch({ metadata: { title: 'Metadata only' }, files: [{ name: 'track.wav' }] })
    const html = await render('metadata-only')

    expect(html).toContain('Metadata only')
    expect(html).toContain('No compatible audio tracks')
    expect(html).toContain('No track descriptions are available')
    expect(html).not.toContain('0:00')
    expect(html).not.toMatch(/<audio|<iframe|archive\.org\/download/)
  })

  it('renders a page-shaped skeleton with a polite loading status', () => {
    const html = renderToStaticMarkup(Loading())

    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('aria-label="Loading recording details"')
    expect(html).toContain('Loading recording details')
    expect((html.match(/<li/g) ?? []).length).toBe(5)
  })

  it.each([
    ['unavailable', { metadata: { title: 'Sensitive title', access_status: 'unavailable' } }, 'Recording unavailable'],
    ['ambiguous', { metadata: { title: 'Sensitive title', access_status: 'ambiguous' } }, 'Recording details withheld']
  ])('renders the %s state with descriptive metadata withheld', async (_label, payload, heading) => {
    stubFetch(payload)
    const html = await render('classified-item')

    expect(html).toContain(heading)
    expect(html).not.toContain('Sensitive title')
    expect(html).not.toContain('<ol')
  })

  it('renders not-found and sanitized service-failure states without exception details', async () => {
    stubFetch({ metadata: { access_status: 'missing' } })
    const notFound = await render('missing-item')
    expect(notFound).toContain('Recording not found')

    stubFetch({ files: [] })
    const failure = await render('invalid-response')
    expect(failure).toContain('Recording details unavailable')
    expect(failure).toContain('Please try again later.')
    expect(failure).not.toContain('invalid response')
  })
})