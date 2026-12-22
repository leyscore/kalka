import { PageReaderError } from '@/app/document/io/web/page'

/**
 * A link the browser could not read: the site refuses other sites, or cannot be reached.
 * `reachable: false` when it is known the site did not answer at all.
 */
export class RemoteFileUnreachableError extends Error {
  override readonly name = 'RemoteFileUnreachableError'
  readonly reachable: boolean | null

  constructor(url: URL, cause: TypeError, options: { reachable?: boolean | null } = {}) {
    super(`Failed to fetch ${url.href}`, { cause })
    this.reachable = options.reachable ?? null
  }
}

/** A link the page reader read, but whose reply is no page: a design file the site refuses others. */
export class RemoteFileNotPageError extends Error {
  override readonly name = 'RemoteFileNotPageError'

  constructor(url: URL) {
    super(`Not a web page: ${url.href}`)
  }
}

/** A link that answered with an error status rather than a file. */
export class RemoteFileStatusError extends Error {
  override readonly name = 'RemoteFileStatusError'
  readonly status: number

  constructor({ status, statusText }: Response) {
    super(`Failed to fetch file: ${status} ${statusText}`)
    this.status = status
  }
}

/** What a failure to read a link means for the person who gave it. */
export function explainLinkFailure(url: URL, error: unknown): unknown {
  if (error instanceof PageReaderError) {
    if (error.reason === 'not-a-page') return new RemoteFileNotPageError(url)
    if (error.reason !== 'unreachable') return error
    return new RemoteFileUnreachableError(url, new TypeError(error.message), { reachable: false })
  }
  // "Failed to fetch" is all a browser says, whether the site refused or could not be reached.
  return error instanceof TypeError ? new RemoteFileUnreachableError(url, error) : error
}
