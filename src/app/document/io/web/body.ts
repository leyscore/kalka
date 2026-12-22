const MIB = 1024 * 1024

/**
 * The most a document fetched from a URL may weigh, well past any real design file. The browser
 * link and the automation bridge take any address: without a limit, one reply could fill the
 * tab's memory.
 */
export const MAX_REMOTE_DOCUMENT_BYTES = 64 * MIB

interface BoundedBodyOptions {
  /** Called when the body is too large, to abort the request rather than drain it. */
  onExceeded?: () => void
  /** What the error says; the limit when left out. */
  sizeError?: string
}

/**
 * A reply's body, refused as soon as it passes `maxBytes`. The bytes that arrive are what counts:
 * `Content-Length` is only the sender's word, missing from a chunked reply, so it can refuse a
 * body early but never let one in.
 */
export async function readBoundedBody(
  response: Response,
  maxBytes: number,
  { onExceeded, sizeError = `exceeds ${Math.floor(maxBytes / MIB)} MiB` }: BoundedBodyOptions = {}
): Promise<Uint8Array<ArrayBuffer>> {
  const assertFits = (size: number) => {
    if (size <= maxBytes) return
    onExceeded?.()
    throw new Error(sizeError)
  }
  assertFits(Number(response.headers.get('content-length')) || 0)

  if (!response.body) {
    const whole = await response.arrayBuffer()
    assertFits(whole.byteLength)
    return new Uint8Array(whole)
  }

  const chunks: BlobPart[] = []
  let size = 0
  // A write that throws cancels the body and rejects with what it threw.
  await response.body.pipeTo(
    new WritableStream<Uint8Array<ArrayBuffer>>({
      write(chunk) {
        size += chunk.byteLength
        assertFits(size)
        chunks.push(chunk)
      }
    })
  )
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

/** A path or address as the address of a file to fetch: absolute, with no fragment. */
export function resolveBrowserFileURL(path: string): URL {
  const url = new URL(path, window.location.href)
  url.hash = ''
  return url
}
