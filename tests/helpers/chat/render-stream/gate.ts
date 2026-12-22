/**
 * Holds a stream at each chunk that `isCheckpoint` picks, until the test lets it on, so that what
 * shows in between can be looked at for as long as needed.
 */
export function createStreamGate<Chunk>(isCheckpoint: (chunk: Chunk) => boolean) {
  let passes = 0
  let state: 'held' | 'open' | 'closed' | 'failed' = 'held'
  let wake: (() => void) | undefined

  const isHeld = () => state === 'held' && passes === 0

  const change = (next: typeof state) => () => {
    // What ended stays ended.
    if (state === 'closed' || state === 'failed') return
    state = next
    wake?.()
  }
  const close = change('closed')

  const nextChange = () =>
    new Promise<void>((resolve) => {
      wake = resolve
    })

  /** Waits for a pass, unless the gate no longer holds anything. */
  async function checkpoint(): Promise<void> {
    while (isHeld()) await nextChange()
    passes = Math.max(0, passes - 1)
  }

  const transform = new TransformStream<Chunk, Chunk>({
    async transform(chunk, stream) {
      if (isCheckpoint(chunk)) await checkpoint()
      if (state === 'failed') throw new Error('Provider disconnected')
      if (state !== 'closed') stream.enqueue(chunk)
    }
  })

  return {
    transform,
    /** Lets one checkpoint pass, now or when it comes. */
    advance() {
      passes += 1
      wake?.()
    },
    /** Lets everything pass from now on. */
    open: change('open'),
    /** Breaks the stream off, as when the provider goes away. */
    fail: change('failed'),
    /** Drops the rest of the stream. */
    close,
    /** Drops the rest of the stream when the request it answers is called off. */
    follow(signal?: AbortSignal) {
      if (signal?.aborted) close()
      else signal?.addEventListener('abort', close, { once: true })
    }
  }
}
