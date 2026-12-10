import { createDeferred } from '@/app/runtime/deferred'

/** A provider sign-in the person stopped before it finished. */
export class SignInAbortedError extends Error {
  constructor() {
    super('Sign-in was cancelled')
    this.name = 'SignInAbortedError'
  }
}

/** Settles with `promise`, or rejects with `SignInAbortedError` as soon as `signal` aborts. */
export async function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new SignInAbortedError()
  const aborted = createDeferred<never>()
  const abort = () => aborted.reject(new SignInAbortedError())
  signal.addEventListener('abort', abort, { once: true })
  try {
    return await Promise.race([promise, aborted.promise])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}
