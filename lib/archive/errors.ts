export type ArchiveErrorCode =
  | 'input'
  | 'timeout'
  | 'network'
  | 'rate_limited'
  | 'response_too_large'
  | 'upstream_http'
  | 'invalid_json'
  | 'invalid_response'

export class ArchiveInputError extends Error {
  readonly code = 'input' as const

  constructor(message: string) {
    super(message)
    this.name = 'ArchiveInputError'
  }
}

export class ArchiveUpstreamError extends Error {
  constructor(
    readonly code: Exclude<ArchiveErrorCode, 'input'>,
    message: string,
    readonly status?: number
  ) {
    super(message)
    this.name = 'ArchiveUpstreamError'
  }
}

export class ArchiveResponseTooLargeError extends Error {
  readonly code = 'response_too_large' as const

  constructor(
    readonly status: number,
    readonly limitBytes: number,
    readonly receivedBytes: number
  ) {
    super(`Archive response exceeded the ${limitBytes} byte limit`)
    this.name = 'ArchiveResponseTooLargeError'
  }
}