import { describe, expect, it } from 'vitest'
import cornellCapture from './fixtures/archive/archive-cornell.compact.json'
import soundboardCapture from './fixtures/archive/archive-soundboard.compact.json'
import winterlandCapture from './fixtures/archive/archive-winterland-search.compact.json'
import { ArchiveClient } from '../lib/archive/client'
import { normalizeArchiveRecording, parseArchiveDuration } from '../lib/archive/normalize'
import type { ArchiveMetadataResponse, ArchiveSearchResponse } from '../lib/archive/types'

const cornellIdentifier = 'gd1977-05-08.137572.mtx-2aud.dusborne.flac16'
const soundboardIdentifier = 'gd66-10-07.sbd.unknown.14102.sbeok.shnf'

describe('captured Archive metadata normalization', () => {
  it('preserves Cornell audio lineage and selects MP3 or Ogg without granting playback eligibility', () => {
    const response = cornellCapture as ArchiveMetadataResponse
    const files = response.files ?? []
    const expectedRows = [
      ['gd77-05-08s1t01.flac', 'Tuning', '01', '40', '00:40', '40'],
      ['gd77-05-08s1t02.flac', 'Minglewood Blues', '02', '323.04', '05:23', '323.04'],
      ['gd77-05-08s1t03.flac', 'Loser', '03', '531.05', '08:51', '531.05'],
      ['gd77-05-08s1t04.flac', 'El Paso', '04', '323.09', '05:23', '323.09'],
      ['gd77-05-08s1t05.flac', 'They Love Each Other', '05', '526.43', '08:46', '526.43'],
      ['gd77-05-08s1t06.flac', 'Jack Straw', '06', '468', '07:48', '468'],
      ['gd77-05-08s1t07.flac', 'Deal', '07', '435.59', '07:15', '435.59'],
      ['gd77-05-08s1t08.flac', 'Lazy Lightning ->', '08', '209.51', '03:29', '209.51'],
      ['gd77-05-08s1t09.flac', 'Supplication', '09', '300.53', '05:00', '300.53'],
      ['gd77-05-08s1t10.flac', 'Brown Eyed Women', '10', '409.85', '06:49', '409.85'],
      ['gd77-05-08s1t11.flac', 'Mama Tried', '11', '224.55', '03:44', '224.55'],
      ['gd77-05-08s1t12.flac', 'Row Jimmy', '12', '768.36', '12:48', '768.36'],
      ['gd77-05-08s1t13.flac', "Dancin' In the Streets", '13', '992.92', '16:32', '992.92'],
      ['gd77-05-08s2t01.flac', 'Take A Step Back', '14', '109.84', '01:49', '109.84'],
      ['gd77-05-08s2t02.flac', 'Scarlet Begonias ->', '15', '690.35', '11:30', '690.35'],
      ['gd77-05-08s2t03.flac', 'Fire on the Mountain', '16', '916.47', '15:16', '916.47'],
      ['gd77-05-08s2t04.flac', 'Estimated Prophet', '17', '570.85', '09:30', '570.85'],
      ['gd77-05-08s2t05.flac', 'Saint Stephen ->', '18', '290.64', '04:50', '290.64'],
      ['gd77-05-08s2t06.flac', 'Not Fade Away ->', '19', '1037.39', '17:17', '1037.39'],
      ['gd77-05-08s2t07.flac', 'Saint Stephen ->', '20', '55.03', '00:55', '55.03'],
      ['gd77-05-08s2t08.flac', 'Morning Dew', '21', '1047.29', '17:27', '1047.29'],
      ['gd77-05-08s2t09.flac', 'One More Saturday Night', '22', '323.2', '05:23', '323.2']
    ] as const
    const originals = files.filter(file => file.source === 'original')
    const mp3Files = files.filter(file => file.format === 'VBR MP3')
    const oggFiles = files.filter(file => file.format === 'Ogg Vorbis')

    expect(response.metadata).toEqual({
      identifier: cornellIdentifier,
      title: 'Grateful Dead Live at Barton Hall on 1977-05-08',
      collection: ['GratefulDead', 'etree', 'stream_only']
    })
    expect(files).toHaveLength(66)
    expect(originals).toHaveLength(22)
    expect(mp3Files).toHaveLength(22)
    expect(oggFiles).toHaveLength(22)
    expect(files.filter(file => file.source === 'derivative')).toHaveLength(44)

    expect(originals).toEqual(expectedRows.map(([name, title, track, length]) => ({
      name,
      source: 'original',
      format: 'Flac',
      private: 'true',
      title,
      creator: 'Grateful Dead',
      album: '1977-05-08 - Barton Hall',
      track,
      length
    })))
    expect(mp3Files).toEqual(expectedRows.map(([name, title, track, , length]) => ({
      name: name.replace('.flac', '.mp3'),
      source: 'derivative',
      format: 'VBR MP3',
      title,
      track,
      length,
      original: name
    })))
    expect(oggFiles).toEqual(expectedRows.map(([name, , , , , length]) => ({
      name: name.replace('.flac', '.ogg'),
      source: 'derivative',
      format: 'Ogg Vorbis',
      length,
      original: name
    })))
    expect(mp3Files.every(file => !Object.prototype.hasOwnProperty.call(file, 'private'))).toBe(true)
    expect(oggFiles.every(file =>
      !Object.prototype.hasOwnProperty.call(file, 'title') && !Object.prototype.hasOwnProperty.call(file, 'track') && !Object.prototype.hasOwnProperty.call(file, 'private')
    )).toBe(true)

    const mp3Originals = mp3Files.map(file => file.original)
    const oggOriginals = oggFiles.map(file => file.original)
    expect(mp3Originals).toEqual(originals.map(file => file.name))
    expect(oggOriginals).toEqual(originals.map(file => file.name))
    expect(new Set(mp3Originals).size).toBe(22)
    expect(new Set(oggOriginals).size).toBe(22)

    const mp3 = normalizeArchiveRecording(cornellIdentifier, response)
    const ogg = normalizeArchiveRecording(cornellIdentifier, response, { compatibleFormats: ['ogg'] })
    const mp3ByOriginal = new Map(mp3Files.map(file => [file.original, file] as const))
    const oggByOriginal = new Map(oggFiles.map(file => [file.original, file] as const))
    const expectedFilenames = expectedRows.map(([filename]) => filename)
    const expectedOrder = expectedRows.map((_, index) => index + 1)

    expect(mp3.tracks).toHaveLength(22)
    expect(ogg.tracks).toHaveLength(22)
    expect(mp3.tracks.map(track => track.order)).toEqual(expectedOrder)
    expect(ogg.tracks.map(track => track.order)).toEqual(expectedOrder)
    expect(mp3.tracks.map(track => track.originalFilename)).toEqual(expectedFilenames)
    expect(ogg.tracks.map(track => track.originalFilename)).toEqual(expectedFilenames)
    expect(mp3.tracks.map(track => track.id)).toEqual(ogg.tracks.map(track => track.id))
    expect(mp3.tracks.map(track => track.id)).toEqual(expectedFilenames.map(filename =>
      JSON.stringify([cornellIdentifier, filename])
    ))
    expect(mp3.tracks.map(track => track.title)).toEqual(expectedRows.map(([, title]) => title))
    expect(ogg.tracks.map(({ title, trackNumber, durationSeconds }) => ({ title, trackNumber, durationSeconds })))
      .toEqual(expectedRows.map(([, title, track, , , duration]) => ({
        title,
        trackNumber: Number(track),
        durationSeconds: parseArchiveDuration(duration)
      })))
    expect(ogg.tracks.map(track => track.title)).toEqual(expectedRows.map(([, title]) => title))
    expect(mp3.tracks.map(track => track.trackNumber)).toEqual(expectedRows.map(([, , track]) => Number(track)))
    expect(ogg.tracks.map(track => track.trackNumber)).toEqual(expectedRows.map(([, , track]) => Number(track)))
    expect(mp3.tracks.every(track => track.discNumber === null)).toBe(true)
    expect(ogg.tracks.every(track => track.discNumber === null)).toBe(true)
    expect(mp3.tracks.map(track => track.selectedFilename)).toEqual(expectedFilenames.map(filename =>
      filename.replace('.flac', '.mp3')
    ))
    expect(ogg.tracks.map(track => track.selectedFilename)).toEqual(expectedFilenames.map(filename =>
      filename.replace('.flac', '.ogg')
    ))
    expect(mp3.tracks.every(track => track.selectedFormat === 'mp3')).toBe(true)
    expect(ogg.tracks.every(track => track.selectedFormat === 'ogg')).toBe(true)
    expect(mp3.tracks.map(track => track.durationSeconds)).toEqual(expectedFilenames.map(filename =>
      parseArchiveDuration(mp3ByOriginal.get(filename)?.length)
    ))
    expect(ogg.tracks.map(track => track.durationSeconds)).toEqual(expectedFilenames.map(filename =>
      parseArchiveDuration(oggByOriginal.get(filename)?.length)
    ))
    expect(mp3.tracks.every(track =>
      track.originalFilePrivate === true && track.selectedFilePrivate === null &&
      track.selectedFilename !== track.originalFilename
    )).toBe(true)
    expect(ogg.tracks.every(track =>
      track.originalFilePrivate === true && track.selectedFilePrivate === null &&
      track.selectedFilename !== track.originalFilename
    )).toBe(true)
    expect(mp3.recording.collectionStreamOnly).toBe(true)
    expect(mp3.recording.accessRestrictedItem).toBeNull()
    expect(ogg.recording.accessRestrictedItem).toBeNull()
    expect(mp3.tracks.every(track =>
      track.playbackEligibility !== 'eligible' && track.downloadEligibility !== 'eligible' && track.playbackUrl === null
    )).toBe(true)
    expect(ogg.tracks.every(track =>
      track.playbackEligibility !== 'eligible' && track.downloadEligibility !== 'eligible' && track.playbackUrl === null
    )).toBe(true)
    expect(mp3).not.toHaveProperty('downloadUrl')
    expect(ogg).not.toHaveProperty('downloadUrl')
    expect(mp3.tracks.every(track => !Object.prototype.hasOwnProperty.call(track, 'downloadUrl'))).toBe(true)
    expect(ogg.tracks.every(track => !Object.prototype.hasOwnProperty.call(track, 'downloadUrl'))).toBe(true)
  })

  it('keeps Soundboard logical tracks while selecting only non-private derivatives and their durations', () => {
    const response = soundboardCapture as ArchiveMetadataResponse
    const mp3 = normalizeArchiveRecording(soundboardIdentifier, response)
    const ogg = normalizeArchiveRecording(soundboardIdentifier, response, { compatibleFormats: ['ogg'] })

    expect(mp3.recording.collectionStreamOnly).toBe(true)
    expect(mp3.recording.accessRestrictedItem).toBe(true)
    expect(mp3.recording.playbackEligibility).toBe('unknown')
    expect(mp3.tracks).toHaveLength(3)
    expect(mp3.tracks.map(track => track.title)).toEqual([
      'Cream Puff War',
      'Good Morning Little Schoolgirl',
      "Stealin'"
    ])
    expect(mp3.tracks.map(track => track.durationSeconds)).toEqual([339, 623, 179])
    expect(mp3.tracks[0]).toMatchObject({
      id: JSON.stringify([soundboardIdentifier, 'gd1966-10-07t01.shn']),
      originalFilename: 'gd1966-10-07t01.shn',
      originalFilePrivate: true,
      selectedFilename: 'gd1966-10-07t01.mp3',
      selectedFormat: 'mp3',
      selectedFilePrivate: null,
      playbackEligibility: 'unknown',
      playbackUrl: null
    })
    expect(ogg.tracks[0]).toMatchObject({
      originalFilename: 'gd1966-10-07t01.shn',
      selectedFilename: 'gd1966-10-07t01.ogg',
      selectedFormat: 'ogg',
      durationSeconds: 339.24
    })
    expect(mp3.tracks[0].id).toBe(ogg.tracks[0].id)
    expect(mp3.tracks.every(track => track.playbackUrl === null)).toBe(true)
    expect(mp3.tracks.every(track => track.selectedFilePrivate !== true)).toBe(true)
  })

  it('retains a private or unsupported logical original with no selected candidate', () => {
    const normalized = normalizeArchiveRecording('private-only', {
      metadata: {},
      files: [
        { name: 'only.shn', source: 'original', private: 'true', length: 216.35 },
        { name: 'boolean.mp3', source: 'original', private: true },
        { name: 'only.afpk', source: 'derivative', original: 'only.shn', private: 'true' }
      ]
    })

    expect(normalized.tracks.find(track => track.originalFilename === 'only.shn')).toMatchObject({
      originalFilename: 'only.shn',
      originalFilePrivate: true,
      selectedFilename: null,
      selectedFormat: null,
      selectedFilePrivate: null,
      durationSeconds: null,
      playbackEligibility: 'ineligible',
      playbackUrl: null
    })
    expect(normalized.tracks.find(track => track.originalFilename === 'boolean.mp3')).toMatchObject({
      originalFilePrivate: true,
      selectedFilename: null,
      selectedFormat: null
    })
    expect(normalized.tracks).toHaveLength(2)
  })

  it('uses numeric track strings, does not infer a disc from sN filename tokens, and is stable when shuffled', () => {
    const files = [
      { name: 'gd-s1t02.mp3', source: 'original', track: '02' },
      { name: 'gd-s1t01.mp3', source: 'original', track: '01' },
      { name: 'gd-s2t01.mp3', source: 'original' }
    ]
    const forward = normalizeArchiveRecording('ordering', { metadata: {}, files })
    const shuffled = normalizeArchiveRecording('ordering', { metadata: {}, files: [...files].reverse() })

    expect(forward.tracks.map(track => track.originalFilename)).toEqual([
      'gd-s1t01.mp3',
      'gd-s1t02.mp3',
      'gd-s2t01.mp3'
    ])
    expect(forward.tracks.map(track => track.discNumber)).toEqual([null, null, null])
    expect(forward.tracks).toEqual(shuffled.tracks)
  })

  it.each([
    ['missing target', 'absent.flac'],
    ['unsafe target', '../song.flac'],
    ['non-audio target', 'cover.jpg']
  ])('does not heuristic-merge a derivative with a %s reference', (_label, original) => {
    const normalized = normalizeArchiveRecording('lineage', {
      metadata: {},
      files: [
        { name: 'song.flac', source: 'original', title: 'Song', track: '1' },
        { name: 'song.mp3', source: 'derivative', original, title: 'Song', track: '1' },
        ...(original === 'cover.jpg' ? [{ name: 'cover.jpg', source: 'original' }] : [])
      ]
    })

    expect(normalized.tracks).toHaveLength(2)
    expect(normalized.tracks.filter(track => track.originalFilename === 'song.flac')).toHaveLength(1)
    expect(normalized.tracks.filter(track => track.originalFilename === 'song.mp3')).toHaveLength(1)
  })

  it('rejects duplicate conflicting original targets and does not recursively resolve derivative chains', () => {
    const normalized = normalizeArchiveRecording('ambiguous-lineage', {
      metadata: {},
      files: [
        { name: 'origin.flac', source: 'original', title: 'First', track: '1' },
        { name: 'origin.flac', source: 'original', title: 'Conflicting', track: '1' },
        { name: 'middle.ogg', source: 'derivative', original: 'origin.flac', title: 'First', track: '1' },
        { name: 'last.mp3', source: 'derivative', original: 'middle.ogg', title: 'First', track: '1' }
      ]
    })

    expect(normalized.tracks).toHaveLength(4)
    expect(new Set(normalized.tracks.map(track => track.id)).size).toBe(4)
  })
})

describe('captured Winterland response-shape compatibility', () => {
  it('accepts the captured Winterland envelope without treating its recorded date query as a live check', async () => {
    const capture = winterlandCapture as ArchiveSearchResponse
    const requestedUrls: URL[] = []
    const client = new ArchiveClient({
      fetch: async input => {
        requestedUrls.push(input instanceof URL ? input : new URL(input.toString()))
        return new Response(JSON.stringify(capture), { status: 200 })
      }
    })

    await expect(client.search({ query: 'Winterland' })).resolves.toEqual(capture)
    expect(capture.response).toMatchObject({ numFound: 16, start: 0 })
    expect(capture.response.docs.length).toBeLessThan(capture.response.numFound)
    expect(requestedUrls[0].searchParams.get('q')).toBe(
      'collection:GratefulDead AND (title:"Winterland" OR creator:"Winterland" OR coverage:"Winterland" OR source:"Winterland")'
    )
    expect(requestedUrls[0].searchParams.get('start')).toBe('0')
    expect(requestedUrls[0].searchParams.has('page')).toBe(false)
    expect(capture.responseHeader).toMatchObject({
      params: { qin: 'collection:GratefulDead AND date:1978-12-31' }
    })
  })
})
