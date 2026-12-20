import { validateArchiveIdentifier } from './client'
import type {
  ArchiveAccessStatus,
  ArchiveAudioFormat,
  ArchiveEligibility,
  ArchiveFile,
  ArchiveMetadataResponse,
  NormalizedArchiveItem,
  NormalizedArchiveTrack
} from './types'

const ARCHIVE_ORIGIN = 'https://archive.org'
const MAX_DURATION_SECONDS = 24 * 60 * 60
const FORMAT_PRIORITY: readonly ArchiveAudioFormat[] = ['mp3', 'ogg', 'flac', 'other']
const AUDIO_EXTENSIONS = new Set([
  'mp3', 'ogg', 'oga', 'flac', 'wav', 'm4a', 'aac', 'opus', 'wma', 'aiff', 'aif', 'ape', 'shn', 'mp2'
])
const DURATION_TOLERANCE_SECONDS = 2

export type ArchiveLookupStatus = 'found' | 'missing' | 'unavailable' | 'unknown'
export type BrowserAudioFormat = Exclude<ArchiveAudioFormat, 'other' | 'unknown'>

export interface NormalizeArchiveOptions {
  lookupStatus?: ArchiveLookupStatus
  compatibleFormats?: readonly BrowserAudioFormat[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(value: unknown): string | null {
  const candidate = Array.isArray(value) ? value.find(item => typeof item === 'string') : value
  if (typeof candidate !== 'string') return null
  const trimmed = candidate.trim()
  return trimmed.length > 0 ? trimmed : null
}

function readCollectionInfo(value: unknown): string[] {
  const entries = typeof value === 'string' ? [value] : Array.isArray(value) ? value : []
  return Array.from(new Set(entries.flatMap(entry => {
    if (typeof entry !== 'string') return []
    const trimmed = entry.trim()
    return trimmed ? [trimmed] : []
  }))).sort(compareText)
}

function readFirstString(record: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = readString(record[key])
    if (value) return value
  }
  return null
}

function parseAccessValue(value: unknown): ArchiveAccessStatus | null {
  const text = typeof value === 'string' ? value.trim() : null
  if (!text) return null

  switch (text.toLowerCase().replace(/[ -]/g, '_')) {
    case 'public':
    case 'open':
      return 'public'
    case 'stream_only':
      return 'stream_only'
    case 'downloadable':
      return 'downloadable'
    case 'restricted':
    case 'access_restricted':
      return 'restricted'
    case 'private':
      return 'private'
    case 'missing':
    case 'not_found':
      return 'missing'
    case 'unavailable':
      return 'unavailable'
    case 'ambiguous':
      return 'ambiguous'
    default:
      return null
  }
}

function parseBooleanEvidence(value: unknown): boolean | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true') return true
    if (normalized === 'false') return false
    if (!normalized) return null
  }
  return undefined
}

function classifyAccess(
  metadata: Record<string, unknown>,
  lookupStatus: ArchiveLookupStatus
): ArchiveAccessStatus {
  const evidence: ArchiveAccessStatus[] = []
  let malformedEvidence = false
  if (lookupStatus === 'missing' || lookupStatus === 'unavailable') evidence.push(lookupStatus)

  for (const key of ['access_status', 'access-status', 'access']) {
    const value = metadata[key]
    if (value === undefined || value === null || value === '') continue
    const status = parseAccessValue(value)
    if (status) evidence.push(status)
    else malformedEvidence = true
  }

  const flags: ReadonlyArray<readonly [string, ArchiveAccessStatus]> = [
    ['private', 'private'],
    ['restricted', 'restricted'],
    ['access-restricted', 'restricted'],
    ['stream_only', 'stream_only'],
    ['stream-only', 'stream_only'],
    ['downloadable', 'downloadable']
  ]
  for (const [key, status] of flags) {
    const value = parseBooleanEvidence(metadata[key])
    if (value === true) evidence.push(status)
    else if (value === undefined) malformedEvidence = true
  }

  const priority: Readonly<Record<ArchiveAccessStatus, number>> = {
    private: 7,
    restricted: 6,
    unavailable: 5,
    missing: 4,
    stream_only: 3,
    downloadable: 2,
    public: 1,
    ambiguous: 0,
    unknown: 0
  }
  const selected = evidence.sort((left, right) => priority[right] - priority[left])[0]
  if (selected && priority[selected] >= priority.missing) return selected
  if (malformedEvidence || evidence.includes('ambiguous')) return 'ambiguous'
  if (selected) return selected
  return 'unknown'
}

function eligibilityForAccess(accessStatus: ArchiveAccessStatus, kind: 'playback' | 'download'): ArchiveEligibility {
  if (['restricted', 'private', 'missing', 'unavailable'].includes(accessStatus)) return 'ineligible'
  if (accessStatus === 'stream_only' && kind === 'download') return 'ineligible'
  return 'unknown'
}

export function parseArchiveDuration(value: unknown): number | null {
  let seconds: number

  if (typeof value === 'number') {
    seconds = value
  } else if (typeof value === 'string') {
    const text = value.trim()
    if (/^\d+(?:\.\d+)?$/.test(text)) {
      seconds = Number(text)
    } else {
      const minutesAndSeconds = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(text)
      const hoursMinutesSeconds = /^(\d+):(\d{2}):(\d{1,2}(?:\.\d+)?)$/.exec(text)

      if (minutesAndSeconds) {
        const minutes = Number(minutesAndSeconds[1])
        const remainder = Number(minutesAndSeconds[2])
        if (remainder >= 60) return null
        seconds = minutes * 60 + remainder
      } else if (hoursMinutesSeconds) {
        const hours = Number(hoursMinutesSeconds[1])
        const minutes = Number(hoursMinutesSeconds[2])
        const remainder = Number(hoursMinutesSeconds[3])
        if (minutes >= 60 || remainder >= 60) return null
        seconds = hours * 3600 + minutes * 60 + remainder
      } else {
        return null
      }
    }
  } else {
    return null
  }

  return Number.isFinite(seconds) && seconds >= 0 && seconds <= MAX_DURATION_SECONDS ? seconds : null
}

function isSafeFilename(filename: string): boolean {
  if (!filename || filename === '.' || filename === '..') return false
  if (/[\\/\u0000-\u001f\u007f-\u009f?#%]/.test(filename)) return false
  try {
    encodeURIComponent(filename)
    return true
  } catch {
    return false
  }
}

export function buildArchiveItemUrl(identifier: string): string | null {
  try {
    const safeIdentifier = validateArchiveIdentifier(identifier)
    return `${ARCHIVE_ORIGIN}/details/${encodeURIComponent(safeIdentifier)}`
  } catch {
    return null
  }
}

export function buildArchivePlaybackUrl(identifier: string, filename: string): string | null {
  if (!isSafeFilename(filename)) return null

  try {
    const safeIdentifier = validateArchiveIdentifier(identifier)
    return `${ARCHIVE_ORIGIN}/download/${encodeURIComponent(safeIdentifier)}/${encodeURIComponent(filename)}`
  } catch {
    return null
  }
}

function getAudioFile(file: ArchiveFile): { filename: string; stem: string; extension: string } | null {
  const filename = file.name
  if (typeof filename !== 'string' || !isSafeFilename(filename)) return null

  const extensionIndex = filename.lastIndexOf('.')
  if (extensionIndex <= 0) return null
  const extension = filename.slice(extensionIndex + 1).toLowerCase()
  if (!AUDIO_EXTENSIONS.has(extension)) return null

  return { filename, stem: filename.slice(0, extensionIndex), extension }
}

function formatForExtension(extension: string): ArchiveAudioFormat {
  if (extension === 'mp3') return 'mp3'
  if (extension === 'ogg' || extension === 'oga') return 'ogg'
  if (extension === 'flac') return 'flac'
  return 'other'
}

function readPositiveInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value
  if (typeof value === 'string') {
    const match = /^\s*(\d+)(?:\s*\/.*)?\s*$/.exec(value)
    if (!match) return null
    const number = Number(match[1])
    return Number.isSafeInteger(number) && number > 0 ? number : null
  }
  return null
}

function readTrackNumbers(file: ArchiveFile, filename: string) {
  let discNumber = readPositiveInteger(file.disc)
  let trackNumber = readPositiveInteger(file.track)
  const filenameNumbers = /(?:^|[^a-z0-9])d(\d+)[-_ ]?t(\d+)(?:[^0-9]|$)/i.exec(filename)

  if (filenameNumbers) {
    discNumber ??= readPositiveInteger(filenameNumbers[1])
    trackNumber ??= readPositiveInteger(filenameNumbers[2])
  }
  return { discNumber, trackNumber }
}

function compareNullableNumber(left: number | null, right: number | null): number {
  if (left === null) return right === null ? 0 : 1
  if (right === null) return -1
  return left - right
}

function compareNullableText(left: string | null, right: string | null): number {
  if (left === null) return right === null ? 0 : 1
  if (right === null) return -1
  return compareText(left, right)
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function isBrowserAudioFormat(format: ArchiveAudioFormat): format is BrowserAudioFormat {
  return format === 'mp3' || format === 'ogg' || format === 'flac'
}

function chooseFile<T extends { format: ArchiveAudioFormat; filename: string }>(
  files: T[],
  compatibleFormats: readonly BrowserAudioFormat[]
): T {
  const compatible = files.filter(file =>
    isBrowserAudioFormat(file.format) && compatibleFormats.includes(file.format)
  )
  const choices = compatible.length > 0 ? compatible : files
  return choices.sort((left, right) => {
    const formatOrder = FORMAT_PRIORITY.indexOf(left.format) - FORMAT_PRIORITY.indexOf(right.format)
    return formatOrder || compareText(left.filename, right.filename)
  })[0]
}

function normalizeTracks(
  files: ArchiveFile[],
  identifier: string,
  accessStatus: ArchiveAccessStatus,
  compatibleFormats: readonly BrowserAudioFormat[]
): NormalizedArchiveTrack[] {
  type Candidate = {
    file: ArchiveFile
    filename: string
    stem: string
    format: ArchiveAudioFormat
    discNumber: number | null
    trackNumber: number | null
    title: string | null
    normalizedTitle: string | null
    durationSeconds: number | null
    identity: string
    duplicateKey: string
  }

  const candidates = new Map<string, Candidate>()

  for (const file of files) {
    if (!isRecord(file)) continue
    const audioFile = getAudioFile(file)
    if (!audioFile) continue
    const format = formatForExtension(audioFile.extension)
    const { discNumber, trackNumber } = readTrackNumbers(file, audioFile.filename)
    const title = readString(file.title)
    const normalizedTitle = title?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() || null
    const durationSeconds = parseArchiveDuration(file.length)
    const identity = JSON.stringify([audioFile.filename, discNumber, trackNumber, title, durationSeconds])
    const duplicateKey = JSON.stringify([audioFile.filename, discNumber, trackNumber, title, durationSeconds])
    if (!candidates.has(duplicateKey)) {
      candidates.set(duplicateKey, {
        file,
        filename: audioFile.filename,
        stem: audioFile.stem,
        format,
        discNumber,
        trackNumber,
        title,
        normalizedTitle,
        durationSeconds,
        identity,
        duplicateKey
      })
    }
  }

  const orderedCandidates = Array.from(candidates.values()).sort((left, right) =>
    compareNullableText(left.normalizedTitle, right.normalizedTitle) ||
    compareNullableNumber(left.discNumber, right.discNumber) ||
    compareNullableNumber(left.trackNumber, right.trackNumber) ||
    compareNullableNumber(left.durationSeconds, right.durationSeconds) ||
    compareText(left.identity, right.identity) ||
    (FORMAT_PRIORITY.indexOf(left.format) - FORMAT_PRIORITY.indexOf(right.format)) ||
    compareText(left.filename, right.filename) ||
    compareText(left.duplicateKey, right.duplicateKey)
  )

  function compatible(left: Candidate, right: Candidate): boolean {
    if (left.discNumber !== null && right.discNumber !== null && left.discNumber !== right.discNumber) return false
    if (left.trackNumber !== null && right.trackNumber !== null && left.trackNumber !== right.trackNumber) return false
    if (left.normalizedTitle && right.normalizedTitle && left.normalizedTitle !== right.normalizedTitle) return false
    if (left.durationSeconds !== null && right.durationSeconds !== null &&
      Math.abs(left.durationSeconds - right.durationSeconds) > DURATION_TOLERANCE_SECONDS) return false

    const sameTrackNumbers = left.discNumber !== null && left.trackNumber !== null &&
      left.discNumber === right.discNumber && left.trackNumber === right.trackNumber
    const sameTitleAndDuration = left.normalizedTitle !== null &&
      left.normalizedTitle === right.normalizedTitle &&
      left.durationSeconds !== null && right.durationSeconds !== null &&
      Math.abs(left.durationSeconds - right.durationSeconds) <= DURATION_TOLERANCE_SECONDS
    return sameTrackNumbers || sameTitleAndDuration
  }

  const groups: Candidate[][] = []
  for (const candidate of orderedCandidates) {
    const matchingGroups = groups.filter(group =>
      group[0].stem === candidate.stem && group.every(member => compatible(candidate, member))
    )
    if (matchingGroups.length === 1) matchingGroups[0].push(candidate)
    else groups.push([candidate])
  }

  const tracks = groups.map(group => {
    const selected = chooseFile(group, compatibleFormats)
    const formatAllowed = isBrowserAudioFormat(selected.format) && compatibleFormats.includes(selected.format)
    const accessPlayback = eligibilityForAccess(accessStatus, 'playback')
    const playbackEligibility = accessPlayback === 'ineligible' || !formatAllowed ? 'ineligible' : 'unknown'
    const groupIdentity = group.map(candidate => candidate.identity).sort(compareText)

    return {
      id: JSON.stringify([identifier, groupIdentity]),
      recordingId: identifier,
      title: selected.title,
      discNumber: selected.discNumber,
      trackNumber: selected.trackNumber,
      durationSeconds: selected.durationSeconds,
      selectedFormat: selected.format,
      playbackUrl: null,
      originalFilename: selected.filename,
      order: 0,
      playbackEligibility,
      downloadEligibility: eligibilityForAccess(accessStatus, 'download')
    } satisfies NormalizedArchiveTrack
  })

  tracks.sort((left, right) =>
    compareNullableNumber(left.discNumber, right.discNumber) ||
    compareNullableNumber(left.trackNumber, right.trackNumber) ||
    compareText(left.originalFilename, right.originalFilename) ||
    compareText(left.id, right.id)
  )

  return tracks.map((track, index) => ({ ...track, order: index + 1 }))
}

export function normalizeArchiveRecording(
  identifier: string,
  response: ArchiveMetadataResponse,
  options: NormalizeArchiveOptions = {}
): NormalizedArchiveItem {
  const safeIdentifier = validateArchiveIdentifier(identifier)
  const root: Record<string, unknown> = isRecord(response) ? response : {}
  const metadata: Record<string, unknown> = isRecord(root.metadata) ? root.metadata : {}
  const lookupStatus = options.lookupStatus ?? 'unknown'
  const accessStatus = classifyAccess(metadata, lookupStatus)
  const files = Array.isArray(root.files) ? root.files.filter(isRecord) : []
  const recordingPlaybackEligibility = eligibilityForAccess(accessStatus, 'playback')

  return {
    recording: {
      identifier: safeIdentifier,
      title: readFirstString(metadata, ['title']),
      artist: readFirstString(metadata, ['artist']),
      concertDate: readFirstString(metadata, ['date']),
      venue: readFirstString(metadata, ['venue']),
      location: readFirstString(metadata, ['location']),
      source: readFirstString(metadata, ['source']),
      collectionInfo: readCollectionInfo(metadata.collection),
      attribution: readFirstString(metadata, ['attribution']),
      itemUrl: buildArchiveItemUrl(safeIdentifier),
      accessStatus,
      playbackEligibility: recordingPlaybackEligibility,
      downloadEligibility: eligibilityForAccess(accessStatus, 'download')
    },
    tracks: normalizeTracks(
      files,
      safeIdentifier,
      accessStatus,
      options.compatibleFormats ?? ['mp3']
    )
  }
}