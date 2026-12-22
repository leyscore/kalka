type Settle<T> = Parameters<ConstructorParameters<typeof Promise<T>>[0]>

/** A promise settled from outside: `resolve` and `reject` belong to whoever holds it. */
export interface Deferred<T> {
  readonly promise: Promise<T>
  readonly resolve: Settle<T>[0]
  readonly reject: Settle<T>[1]
}

/**
 * What `Promise.withResolvers()` makes, for the browsers we support that lack it
 * (`@/app/shell/support/baseline`).
 */
export function createDeferred<T>(): Deferred<T> {
  const settle: { with?: Settle<T> } = {}
  const promise = new Promise<T>((...functions) => {
    settle.with = functions
  })
  // A promise calls its executor before the constructor returns.
  if (!settle.with) throw new Error('The promise did not start')
  const [resolve, reject] = settle.with
  return { promise, resolve, reject }
}
