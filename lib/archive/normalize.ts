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

  if (parseBooleanEvidence(metadata['access-restricted-item']) === undefined) malformedEvidence = true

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
  let setNumber: number | null = null
  const filenameNumbers = /(?:^|[^a-z0-9])d(\d+)[-_ ]?t(\d+)(?:[^0-9]|$)/i.exec(filename)
  const filenameSetNumbers = /s(\d+)[-_ ]?t(\d+)(?:[^0-9]|$)/i.exec(filename)

  if (filenameNumbers) {
    discNumber ??= readPositiveInteger(filenameNumbers[1])
    trackNumber ??= readPositiveInteger(filenameNumbers[2])
  } else if (filenameSetNumbers) {
    setNumber = readPositiveInteger(filenameSetNumbers[1])
    trackNumber ??= readPositiveInteger(filenameSetNumbers[2])
  }
  return { discNumber, setNumber, trackNumber }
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
    setNumber: number | null
    explicitTrackNumber: number | null
    trackNumber: number | null
    title: string | null
    normalizedTitle: string | null
    durationSeconds: number | null
    source: string | null
    originalReference: string | null
    hasOriginalReference: boolean
    filePrivate: boolean | null
    identity: string
    duplicateKey: string
  }

  const candidates = new Map<string, Candidate>()

  for (const file of files) {
    if (!isRecord(file)) continue
    const audioFile = getAudioFile(file)
    if (!audioFile) continue
    const format = formatForExtension(audioFile.extension)
    const { discNumber, setNumber, trackNumber } = readTrackNumbers(file, audioFile.filename)
    const explicitTrackNumber = readPositiveInteger(file.track)
    const title = readString(file.title)
    const normalizedTitle = title?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() || null
    const durationSeconds = parseArchiveDuration(file.length)
    const source = typeof file.source === 'string' ? file.source : null
    const hasOriginalReference = Object.prototype.hasOwnProperty.call(file, 'original')
    const originalReference = typeof file.original === 'string' ? file.original : null
    const privateEvidence = parseBooleanEvidence(file.private)
    const filePrivate = privateEvidence === undefined ? true : privateEvidence
    const identity = JSON.stringify([audioFile.filename, discNumber, trackNumber, title, durationSeconds, source, originalReference, filePrivate])
    const duplicateKey = JSON.stringify(file)
    if (!candidates.has(duplicateKey)) {
      candidates.set(duplicateKey, {
        file,
        filename: audioFile.filename,
        stem: audioFile.stem,
        format,
        discNumber,
        setNumber,
        explicitTrackNumber,
        trackNumber,
        title,
        normalizedTitle,
        durationSeconds,
        source,
        originalReference,
        hasOriginalReference,
        filePrivate,
        identity,
        duplicateKey
      })
    }
  }

  const orderedCandidates = Array.from(candidates.values()).sort((left, right) =>
    compareText(left.identity, right.identity) || compareText(left.duplicateKey, right.duplicateKey)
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

  type TrackGroup = { root: Candidate | null; members: Candidate[]; validatedLineage: boolean }
  const groups: TrackGroup[] = []
  const assigned = new Set<Candidate>()
  const originalsByName = new Map<string, Candidate[]>()

  for (const candidate of orderedCandidates.filter(item => item.source === 'original')) {
    const matches = originalsByName.get(candidate.filename) ?? []
    matches.push(candidate)
    originalsByName.set(candidate.filename, matches)
    groups.push({ root: candidate, members: [candidate], validatedLineage: true })
    assigned.add(candidate)
  }

  for (const candidate of orderedCandidates.filter(item => item.source === 'derivative' && item.hasOriginalReference)) {
    const reference = candidate.originalReference
    const targets = reference && isSafeFilename(reference) ? originalsByName.get(reference) ?? [] : []
    if (targets.length === 1) {
      const target = targets[0]
      const group = groups.find(item => item.root === target)
      group?.members.push(candidate)
      if (group) assigned.add(candidate)
    }
    if (!assigned.has(candidate)) {
      groups.push({ root: null, members: [candidate], validatedLineage: false })
      assigned.add(candidate)
    }
  }

  const fallbackCandidates = orderedCandidates.filter(candidate => {
    if (assigned.has(candidate) || candidate.source === 'original') return false
    return !candidate.hasOriginalReference && (candidate.source === null || candidate.source !== 'derivative')
  }).sort((left, right) =>
    compareNullableText(left.normalizedTitle, right.normalizedTitle) ||
    compareNullableNumber(left.discNumber, right.discNumber) ||
    compareNullableNumber(left.setNumber, right.setNumber) ||
    compareNullableNumber(left.trackNumber, right.trackNumber) ||
    compareNullableNumber(left.durationSeconds, right.durationSeconds) ||
    compareText(left.identity, right.identity) || compareText(left.duplicateKey, right.duplicateKey)
  )
  for (const candidate of orderedCandidates) {
    if (assigned.has(candidate) || candidate.source === 'original' || fallbackCandidates.includes(candidate)) continue
    groups.push({ root: null, members: [candidate], validatedLineage: false })
    assigned.add(candidate)
  }
  const fallbackGroups: Candidate[][] = []
  for (const candidate of fallbackCandidates) {
    const matches = fallbackGroups.filter(group =>
      group[0].stem === candidate.stem && group.every(member => compatible(candidate, member))
    )
    if (matches.length === 1) matches[0].push(candidate)
    else fallbackGroups.push([candidate])
  }

  for (const fallbackGroup of fallbackGroups) {
    const matchingLineageGroups = groups.filter(group =>
      group.root !== null && group.members.some(member => member.stem === fallbackGroup[0].stem) &&
      fallbackGroup.every(candidate => group.members.every(member => compatible(candidate, member)))
    )
    if (matchingLineageGroups.length === 1) {
      matchingLineageGroups[0].members.push(...fallbackGroup)
    } else {
      groups.push({ root: null, members: fallbackGroup, validatedLineage: false })
    }
  }

  const setNumbersByTrackId = new Map<string, number | null>()
  const tracks = groups.map(group => {
    const selectable = group.members.filter(candidate =>
      candidate.filePrivate !== true && isBrowserAudioFormat(candidate.format) &&
      compatibleFormats.includes(candidate.format)
    )
    selectable.sort((left, right) =>
      FORMAT_PRIORITY.indexOf(left.format) - FORMAT_PRIORITY.indexOf(right.format) ||
      compareText(left.filename, right.filename) || compareText(left.identity, right.identity)
    )
    const selected = selectable[0] ?? null
    const representative = selected ?? group.root ?? group.members[0]
    const formatAllowed = selected !== null
    const accessPlayback = eligibilityForAccess(accessStatus, 'playback')
    const playbackEligibility = accessPlayback === 'ineligible' || !formatAllowed ? 'ineligible' : 'unknown'
    const identity = group.root?.filename ?? representative.filename
    const duplicateOriginals = group.root
      ? originalsByName.get(group.root.filename)?.length !== 1
      : false
    const id = group.validatedLineage && !duplicateOriginals
      ? JSON.stringify([identifier, group.root?.filename])
      : JSON.stringify([identifier, group.members.map(candidate => candidate.identity).sort(compareText)])
    setNumbersByTrackId.set(id, representative.setNumber)
    const publicMembers = group.members.filter(candidate => candidate.filePrivate !== true)
    const knownTitles = publicMembers.flatMap(candidate =>
      candidate.title && candidate.normalizedTitle
        ? [{ title: candidate.title, normalizedTitle: candidate.normalizedTitle }]
        : []
    )
    const distinctTitles = new Set(knownTitles.map(candidate => candidate.normalizedTitle))
    const logicalTitle = distinctTitles.size === 1
      ? (group.root?.filePrivate !== true ? group.root?.title : null) ?? knownTitles.map(candidate => candidate.title).sort(compareText)[0] ?? null
      : null
    const explicitTrackNumbers = new Set(publicMembers.flatMap(candidate =>
      candidate.explicitTrackNumber === null ? [] : [candidate.explicitTrackNumber]
    ))
    const inferredTrackNumbers = new Set(publicMembers.flatMap(candidate =>
      candidate.trackNumber === null ? [] : [candidate.trackNumber]
    ))
    const logicalTrackNumber = explicitTrackNumbers.size === 1
      ? Array.from(explicitTrackNumbers)[0]
      : explicitTrackNumbers.size > 1 || inferredTrackNumbers.size > 1
        ? null
        : Array.from(inferredTrackNumbers)[0] ?? null

    return {
      id,
      recordingId: identifier,
      title: group.validatedLineage ? logicalTitle : representative.title,
      discNumber: representative.discNumber,
      trackNumber: group.validatedLineage ? logicalTrackNumber : representative.trackNumber,
      durationSeconds: selected?.durationSeconds ?? null,
      selectedFormat: selected?.format ?? null,
      playbackUrl: null,
      originalFilename: group.root?.filename ?? identity,
      selectedFilename: selected?.filename ?? null,
      originalFilePrivate: group.root?.filePrivate ?? null,
      selectedFilePrivate: selected?.filePrivate ?? null,
      order: 0,
      playbackEligibility,
      downloadEligibility: eligibilityForAccess(accessStatus, 'download')
    } satisfies NormalizedArchiveTrack
  })

  tracks.sort((left, right) =>
    compareNullableNumber(left.discNumber, right.discNumber) ||
    compareNullableNumber(setNumbersByTrackId.get(left.id) ?? null, setNumbersByTrackId.get(right.id) ?? null) ||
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
  const collectionInfo = readCollectionInfo(metadata.collection)
  const accessRestrictedEvidence = parseBooleanEvidence(metadata['access-restricted-item'])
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
      collectionInfo,
      collectionStreamOnly: collectionInfo.includes('stream_only'),
      accessRestrictedItem: accessRestrictedEvidence === true || accessRestrictedEvidence === false
        ? accessRestrictedEvidence
        : null,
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