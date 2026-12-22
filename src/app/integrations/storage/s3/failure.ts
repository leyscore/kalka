import { IS_BROWSER, WEB_APP_ORIGIN } from '@/constants'

/** A bucket's refusal, with the status and the S3 code it came with. */
export class S3HttpError extends Error {
  override readonly name = 'S3HttpError'

  constructor(
    readonly status: number,
    message: string,
    /** Null when the reply had no error document to read it from. */
    readonly code: string | null = null
  ) {
    super(message)
  }
}

/** No reply at all, which in a browser is most often a bucket that does not allow the site. */
export class BucketUnreachableError extends Error {
  override readonly name = 'BucketUnreachableError'

  constructor(cause?: unknown) {
    const site = IS_BROWSER ? window.location.origin : WEB_APP_ORIGIN
    super(
      `The browser could not reach this bucket from ${site}. Your bucket may not allow requests from this site, or the endpoint may be unavailable. Add this site to the bucket’s allowed CORS origins, then try again.`,
      { cause }
    )
  }
}

/** How Chromium, Firefox and WebKit word a request that got no reply. */
const NO_REPLY =
  /failed to fetch|networkerror|network request failed|load failed|cors|access-control/i

/** Browsers do not say why a request was blocked, only that `fetch` failed, in their own words. */
export function gotNoReply(error: unknown): boolean {
  if (error instanceof BucketUnreachableError || error instanceof TypeError) return true
  return error instanceof Error && NO_REPLY.test(error.message)
}
