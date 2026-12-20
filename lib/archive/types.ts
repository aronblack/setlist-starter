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