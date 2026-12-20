export interface ArchiveSearchDocument {
  [field: string]: unknown
}

export interface ArchiveSearchResponse {
  response: {
    numFound: number
    start: number
    docs: ArchiveSearchDocument[]
  }
  [field: string]: unknown
}

export interface ArchiveFile {
  [field: string]: unknown
}

export interface ArchiveMetadataResponse {
  metadata: Record<string, unknown>
  files?: ArchiveFile[]
  [field: string]: unknown
}

export type ArchiveAccessStatus =
  | 'public'
  | 'stream_only'
  | 'downloadable'
  | 'restricted'
  | 'private'
  | 'missing'
  | 'unavailable'
  | 'ambiguous'
  | 'unknown'

export type ArchiveEligibility = 'eligible' | 'ineligible' | 'unknown'

export type ArchiveAudioFormat = 'mp3' | 'ogg' | 'flac' | 'other' | 'unknown'

export interface NormalizedArchiveRecording {
  identifier: string
  title: string | null
  artist: string | null
  concertDate: string | null
  venue: string | null
  location: string | null
  source: string | null
  collectionInfo: readonly string[]
  attribution: string | null
  itemUrl: string | null
  accessStatus: ArchiveAccessStatus
  playbackEligibility: ArchiveEligibility
  downloadEligibility: ArchiveEligibility
}

export interface NormalizedArchiveTrack {
  id: string
  recordingId: string
  title: string | null
  discNumber: number | null
  trackNumber: number | null
  durationSeconds: number | null
  selectedFormat: ArchiveAudioFormat
  playbackUrl: string | null
  originalFilename: string
  order: number
  playbackEligibility: ArchiveEligibility
  downloadEligibility: ArchiveEligibility
}

export interface NormalizedArchiveItem {
  recording: NormalizedArchiveRecording
  tracks: NormalizedArchiveTrack[]
}