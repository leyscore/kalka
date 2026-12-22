/** A lock whose holders have it one after the other, in the order they ask. */
export function createMutex() {
  let free = Promise.resolve()
  /** Waits for its turn, and gives what ends it. */
  return () =>
    new Promise<() => void>((begin) => {
      free = free.then(
        () =>
          new Promise((end) => {
            begin(end)
          })
      )
    })
}

const documentLocks = new WeakMap<object, ReturnType<typeof createMutex>>()

/**
 * The one lock for edits recorded as what a document changed over a call, such as an agent's
 * tool call or an automation script: each records the whole page, so two that overlap would each
 * record the other's changes and undo them together. Every agent of a document, the chat's and
 * MCP's alike, takes the same lock.
 */
export function documentEditLock(document: object): ReturnType<typeof createMutex> {
  let lock = documentLocks.get(document)
  if (!lock) {
    lock = createMutex()
    documentLocks.set(document, lock)
  }
  return lock
}

/** Runs the tasks it is given one at a time, in order; one that fails does not hold the next. */
export function createTaskQueue() {
  const acquire = createMutex()
  return async function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const release = await acquire()
    try {
      return await task()
    } finally {
      release()
    }
  }
}
