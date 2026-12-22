import { createDeferred } from './deferred'

/**
 * The result, or the signal's own failure as soon as it aborts: whoever waited goes on at once,
 * and the work itself is left to end when it does.
 */
export function unlessAborted<T>(result: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return result
  const { promise: aborted, reject } = createDeferred<never>()
  const stop = () => reject(signal.reason)
  if (signal.aborted) stop()
  signal.addEventListener('abort', stop)
  return Promise.race([result, aborted]).finally(() => signal.removeEventListener('abort', stop))
}
