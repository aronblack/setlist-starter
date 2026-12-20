import { describe, expect, it } from 'vitest'
import {
  buildArchiveItemUrl,
  buildArchivePlaybackUrl,
  normalizeArchiveRecording,
  parseArchiveDuration
} from '../lib/archive/normalize'
import type { ArchiveMetadataResponse } from '../lib/archive/types'

const identifier = 'gd1977-05-08.sbd'

function metadataResponse(value: unknown): ArchiveMetadataResponse {
  return value as ArchiveMetadataResponse
}

describe('parseArchiveDuration', () => {
  it.each([
    [125, 125],
    ['125.75', 125.75],
    ['3:26', 206],
    ['3:26.5', 206.5],
    ['1:02:03', 3723],
    ['1:02:03.5', 3723.5],
    [undefined, null],
    [null, null],
    ['not a duration', null],
    ['3:60', null],
    ['1:60:00', null],
    [-1, null],
    [86401, null],
    ['Infinity', null]
  ])('parses %s as %s', (value, expected) => {
    expect(parseArchiveDuration(value)).toBe(expected)
  })
})

describe('Archive URL builders', () => {
  it('uses only the fixed Archive origin and encodes a safe filename segment', () => {
    expect(buildArchiveItemUrl(identifier)).toBe(`https://archive.org/details/${identifier}`)
    expect(buildArchivePlaybackUrl(identifier, 'disc 1 - track 01.mp3'))
      .toBe(`https://archive.org/download/${identifier}/disc%201%20-%20track%2001.mp3`)
    expect(buildArchiveItemUrl('../elsewhere')).toBeNull()
    expect(buildArchivePlaybackUrl(identifier, '../track.mp3')).toBeNull()
    expect(buildArchivePlaybackUrl(identifier, 'disc/track.mp3')).toBeNull()
    expect(buildArchivePlaybackUrl(identifier, 'disc\\track.mp3')).toBeNull()
    expect(buildArchivePlaybackUrl(identifier, 'track?.mp3')).toBeNull()
    expect(buildArchivePlaybackUrl(identifier, 'track\u0000.mp3')).toBeNull()
    expect(buildArchivePlaybackUrl(identifier, '\uD800.mp3')).toBeNull()
  })
})

describe('normalizeArchiveRecording', () => {
  it('normalizes known synthetic fields and selects exact-stem formats in stable track order', () => {
    const response = metadataResponse({
      metadata: {
        title: 'Synthetic Concert',
        artist: 'Synthetic Artist',
        date: '1977-05-08',
        venue: 'Synthetic Hall',
        location: 'Ithaca, NY',
        source: 'Audience',
        collection: 'GratefulDead',
        attribution: 'Synthetic attribution',
        access_status: 'public',
        url: 'https://untrusted.example/audio.mp3'
      },
      files: [
        { name: 'gd-d1t02.flac', title: 'Second', length: '3:00' },
        { name: 'gd-d1t02.mp3', title: 'Second', length: '180.25' },
        { name: 'gd-d2t01.ogg', title: 'Third', length: '1:02:03' },
        { name: 'gd-d1t01.mp3', title: 'First', track: '1' },
        { name: 'gd-d1t01.mp3', title: 'Duplicate row', track: '1' },
        { name: 'song.mp3', title: 'Similar title A' },
        { name: 'song-remaster.mp3', title: 'Similar title B' },
        { name: 'cover.jpg', title: 'Unrelated image' },
        { name: 'metadata.xml' },
        { name: '../unsafe.mp3' }
      ]
    })

    const normalized = normalizeArchiveRecording(identifier, response, {
      compatibleFormats: ['mp3', 'ogg', 'flac']
    })

    expect(normalized.recording).toEqual({
      identifier,
      title: 'Synthetic Concert',
      artist: 'Synthetic Artist',
      concertDate: '1977-05-08',
      venue: 'Synthetic Hall',
      location: 'Ithaca, NY',
      source: 'Audience',
      collectionInfo: ['GratefulDead'],
      attribution: 'Synthetic attribution',
      itemUrl: `https://archive.org/details/${identifier}`,
      accessStatus: 'public',
      playbackEligibility: 'unknown',
      downloadEligibility: 'unknown'
    })
    expect(normalized.tracks.map(track => ({
      filename: track.originalFilename,
      format: track.selectedFormat,
      disc: track.discNumber,
      number: track.trackNumber,
      duration: track.durationSeconds,
      order: track.order
    }))).toEqual([
      { filename: 'gd-d1t01.mp3', format: 'mp3', disc: 1, number: 1, duration: null, order: 1 },
      { filename: 'gd-d1t01.mp3', format: 'mp3', disc: 1, number: 1, duration: null, order: 2 },
      { filename: 'gd-d1t02.mp3', format: 'mp3', disc: 1, number: 2, duration: 180.25, order: 3 },
      { filename: 'gd-d2t01.ogg', format: 'ogg', disc: 2, number: 1, duration: 3723, order: 4 },
      { filename: 'song-remaster.mp3', format: 'mp3', disc: null, number: null, duration: null, order: 5 },
      { filename: 'song.mp3', format: 'mp3', disc: null, number: null, duration: null, order: 6 }
    ])
    expect(normalized.tracks.every(track => track.playbackUrl === null)).toBe(true)
    expect(normalized.tracks.every(track => track.playbackEligibility === 'unknown')).toBe(true)
    expect(normalized.tracks.every(track => track.downloadEligibility === 'unknown')).toBe(true)
    expect(normalized.tracks.some(track => track.playbackUrl?.includes('untrusted.example'))).toBe(false)
  })

  it('chooses MP3 over Ogg and FLAC only among compatibility-allowed variants', () => {
    const response = metadataResponse({
      metadata: {},
      files: [
        { name: 'track.flac', disc: 1, track: 1 },
        { name: 'track.ogg', disc: 1, track: 1 },
        { name: 'track.mp3', disc: 1, track: 1 }
      ]
    })

    expect(normalizeArchiveRecording(identifier, response).tracks[0].selectedFormat).toBe('mp3')
    expect(normalizeArchiveRecording(identifier, response, { compatibleFormats: ['mp3', 'ogg', 'flac'] })
      .tracks[0].selectedFormat).toBe('mp3')
    expect(normalizeArchiveRecording(identifier, response, { compatibleFormats: ['ogg', 'flac'] })
      .tracks[0].selectedFormat).toBe('ogg')
    expect(normalizeArchiveRecording(identifier, response).tracks[0].playbackEligibility).toBe('unknown')
    expect(normalizeArchiveRecording(identifier, response).tracks[0].playbackUrl).toBeNull()
  })

  it('keeps unsupported audio metadata but marks its playback ineligible', () => {
    const normalized = normalizeArchiveRecording(identifier, metadataResponse({
      metadata: { access_status: 'public' },
      files: [{ name: 'track.wav', length: 60 }]
    }))

    expect(normalized.tracks).toMatchObject([{
      selectedFormat: 'other',
      playbackEligibility: 'ineligible',
      playbackUrl: null
    }])
  })

  it.each([
    ['restricted flag', { restricted: true }, 'restricted', 'ineligible', 'ineligible', undefined],
    ['private flag', { private: true }, 'private', 'ineligible', 'ineligible', undefined],
    ['stream-only status', { access_status: 'stream-only' }, 'stream_only', 'unknown', 'ineligible', undefined],
    ['downloadable status', { access_status: 'downloadable' }, 'downloadable', 'unknown', 'unknown', undefined],
    ['ambiguous status', { access_status: 'member-permission' }, 'ambiguous', 'unknown', 'unknown', undefined],
    ['missing status', {}, 'missing', 'ineligible', 'ineligible', { lookupStatus: 'missing' }],
    ['unavailable status', {}, 'unavailable', 'ineligible', 'ineligible', { lookupStatus: 'unavailable' }]
  ] as const)('keeps %s rights conservative', (_label, metadata, accessStatus, playback, download, options) => {
    const normalized = normalizeArchiveRecording(identifier, metadataResponse({
      metadata,
      files: [{ name: 'track.mp3' }]
    }), options)

    expect(normalized.recording.accessStatus).toBe(accessStatus)
    expect(normalized.recording.playbackEligibility).toBe(playback)
    expect(normalized.recording.downloadEligibility).toBe(download)
    expect(normalized.tracks[0].playbackEligibility).toBe(playback)
    expect(normalized.tracks[0].downloadEligibility).toBe(download)
    expect(normalized.tracks[0].playbackUrl).toBeNull()
  })

  it('preserves unknown fields as null and handles malformed or empty metadata safely', () => {
    const empty = normalizeArchiveRecording(identifier, metadataResponse({ metadata: {} }))
    expect(empty.recording).toMatchObject({
      title: null,
      artist: null,
      concertDate: null,
      venue: null,
      location: null,
      source: null,
      collectionInfo: [],
      attribution: null,
      accessStatus: 'unknown'
    })
    expect(empty.tracks).toEqual([])
    expect(normalizeArchiveRecording(identifier, metadataResponse(null)).tracks).toEqual([])
    expect(normalizeArchiveRecording(identifier, metadataResponse({ metadata: 'invalid', files: 'invalid' })).tracks)
      .toEqual([])
  })

  it('returns deterministic IDs and ordering when called repeatedly', () => {
    const response = metadataResponse({
      metadata: {},
      files: [
        { name: 'd2t02.mp3' },
        { name: 'd1t02.mp3' },
        { name: 'd1t01.mp3' },
        { name: 'unnumbered.mp3' }
      ]
    })

    const first = normalizeArchiveRecording(identifier, response).tracks
    const second = normalizeArchiveRecording(identifier, response).tracks
    expect(first).toEqual(second)
    expect(first.map(track => track.order)).toEqual([1, 2, 3, 4])
    expect(first.every(track => track.id.includes(identifier))).toBe(true)
    expect(new Set(first.map(track => track.id)).size).toBe(first.length)
  })

  it('keeps same-stem files separate when metadata does not corroborate identity', () => {
    const normalized = normalizeArchiveRecording(identifier, metadataResponse({
      metadata: {},
      files: [{ name: 'uncorroborated.mp3' }, { name: 'uncorroborated.flac' }]
    }))

    expect(normalized.tracks).toHaveLength(2)
    expect(new Set(normalized.tracks.map(track => track.id)).size).toBe(2)
  })

  it.each([
    ['disc mismatch', { disc: 1, track: 1 }, { disc: 2, track: 1 }, 'Same', 100, 100],
    ['track mismatch', { disc: 1, track: 1 }, { disc: 1, track: 2 }, 'Same', 100, 100],
    ['title mismatch', { disc: 1, track: 1 }, { disc: 1, track: 1 }, 'Different', 100, 100],
    ['duration conflict', {}, {}, 'Same', 100, 103]
  ] as const)('does not merge candidates with a %s', (_label, firstNumbers, secondNumbers, secondTitle, firstDuration, secondDuration) => {
    const normalized = normalizeArchiveRecording(identifier, metadataResponse({
      metadata: {},
      files: [
        { name: 'variant.mp3', ...firstNumbers, title: 'Same', length: firstDuration },
        { name: 'variant.flac', ...secondNumbers, title: secondTitle, length: secondDuration }
      ]
    }))

    expect(normalized.tracks).toHaveLength(2)
  })

  it.each([[102, 1], [102.01, 2]])(
    'applies the two-second title-and-duration tolerance at %s seconds',
    (secondDuration, expectedCount) => {
      const normalized = normalizeArchiveRecording(identifier, metadataResponse({
        metadata: {},
        files: [
          { name: 'variant.mp3', title: '  Song   Name ', length: 100 },
          { name: 'variant.flac', title: 'song name', length: secondDuration }
        ]
      }))

      expect(normalized.tracks).toHaveLength(expectedCount)
    }
  )

  it('uses complete-link grouping to prevent duration-tolerance chains', () => {
    const files = [
      { name: 'variant.mp3', title: 'Same Song', length: 100 },
      { name: 'variant.ogg', title: 'Same Song', length: 102 },
      { name: 'variant.flac', title: 'Same Song', length: 104 }
    ]
    const normalized = normalizeArchiveRecording(identifier, metadataResponse({
      metadata: {},
      files
    }))
    const reversed = normalizeArchiveRecording(identifier, metadataResponse({
      metadata: {},
      files: [...files].reverse()
    }))

    expect(normalized.tracks).toHaveLength(2)
    expect(normalized.tracks).toEqual(reversed.tracks)
  })

  it('preserves filename whitespace and encodes the exact name as one URL segment', () => {
    const filename = ' track 01 .mp3'
    const normalized = normalizeArchiveRecording(identifier, metadataResponse({
      metadata: {},
      files: [{ name: filename }]
    }))

    expect(normalized.tracks[0].originalFilename).toBe(filename)
    expect(buildArchivePlaybackUrl(identifier, filename))
      .toBe(`https://archive.org/download/${identifier}/%20track%2001%20.mp3`)
  })

  it('normalizes collection metadata into sorted, unique descriptive strings', () => {
    expect(normalizeArchiveRecording(identifier, metadataResponse({
      metadata: { collection: ' GratefulDead ' }
    })).recording.collectionInfo).toEqual(['GratefulDead'])
    expect(normalizeArchiveRecording(identifier, metadataResponse({
      metadata: { collection: ['Other', ' GratefulDead ', '', 'Other', 4, null] }
    })).recording.collectionInfo).toEqual(['GratefulDead', 'Other'])
    expect(normalizeArchiveRecording(identifier, metadataResponse({
      metadata: { collection: { malformed: true } }
    })).recording.collectionInfo).toEqual([])
  })

  it.each([
    ['public overridden by private', { access_status: 'public', private: true }, 'private', undefined],
    ['public overridden by restricted', { access_status: 'public', restricted: true }, 'restricted', undefined],
    ['downloadable overridden by stream-only', { access_status: 'downloadable', access: 'stream-only' }, 'stream_only', undefined],
    ['stream-only overridden by restricted', { access_status: 'stream-only', restricted: true }, 'restricted', undefined],
    ['public overridden by missing lookup', { access_status: 'public' }, 'missing', { lookupStatus: 'missing' }],
    ['public overridden by unavailable lookup', { access_status: 'public' }, 'unavailable', { lookupStatus: 'unavailable' }],
    ['malformed status alongside public', { access_status: 'public', access: 'unexpected-value' }, 'ambiguous', undefined],
    ['malformed flag alongside public', { access_status: 'public', downloadable: 'sometimes' }, 'ambiguous', undefined]
  ] as const)('aggregates access evidence: %s', (_label, metadata, expectedStatus, options) => {
    const normalized = normalizeArchiveRecording(identifier, metadataResponse({
      metadata,
      files: [{ name: 'track.mp3' }]
    }), options)

    expect(normalized.recording.accessStatus).toBe(expectedStatus)
    expect(normalized.recording.playbackEligibility).not.toBe('eligible')
    expect(normalized.recording.downloadEligibility).not.toBe('eligible')
    expect(normalized.tracks[0].playbackEligibility).not.toBe('eligible')
    expect(normalized.tracks[0].downloadEligibility).not.toBe('eligible')
    expect(normalized.tracks[0].playbackUrl).toBeNull()
  })

  it('keeps conflicting duplicate filenames separate and deterministic when reversed', () => {
    const rows = [
      { name: 'duplicate.mp3', title: 'First Title', disc: 1, track: 1, length: 100 },
      { name: 'duplicate.mp3', title: 'Conflicting Title', disc: 1, track: 1, length: 100 }
    ]
    const forward = normalizeArchiveRecording(identifier, metadataResponse({ metadata: {}, files: rows })).tracks
    const reversed = normalizeArchiveRecording(identifier, metadataResponse({
      metadata: {},
      files: [...rows].reverse()
    })).tracks

    expect(forward).toEqual(reversed)
    expect(forward).toHaveLength(2)
    expect(new Set(forward.map(track => track.id)).size).toBe(2)
    expect(forward.map(track => track.title).sort()).toEqual(['Conflicting Title', 'First Title'])
  })

  it('keeps track IDs stable when compatible format preferences change', () => {
    const response = metadataResponse({
      metadata: {},
      files: [
        { name: 'track.flac', disc: 1, track: 1, title: 'Song', length: 100 },
        { name: 'track.mp3', disc: 1, track: 1, title: 'Song', length: 101 },
        { name: 'track.ogg', disc: 1, track: 1, title: 'Song', length: 100 }
      ]
    })
    const mp3 = normalizeArchiveRecording(identifier, response, { compatibleFormats: ['mp3'] }).tracks[0]
    const ogg = normalizeArchiveRecording(identifier, response, { compatibleFormats: ['ogg'] }).tracks[0]

    expect(mp3.selectedFormat).toBe('mp3')
    expect(ogg.selectedFormat).toBe('ogg')
    expect(mp3.id).toBe(ogg.id)
  })

  it('returns identical IDs and ordering for shuffled file lists', () => {
    const rows = [
      { name: 'd1t01.mp3', title: 'Opening', length: 100 },
      { name: 'd1t01.flac', title: 'Opening', length: 101 },
      { name: 'loose.mp3', title: 'Unknown A' },
      { name: 'loose.flac', title: 'Unknown B' }
    ]
    const forward = normalizeArchiveRecording(identifier, metadataResponse({ metadata: {}, files: rows })).tracks
    const shuffled = normalizeArchiveRecording(identifier, metadataResponse({
      metadata: {},
      files: [rows[3], rows[1], rows[2], rows[0]]
    })).tracks

    expect(forward).toEqual(shuffled)
  })
})