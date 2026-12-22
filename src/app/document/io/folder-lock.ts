/** The last work asked for on each folder, so the next one starts once it ended. */
const lastWork = new Map<string, Promise<unknown>>()

function inAnyWindow<T>(folder: string, work: () => Promise<T>): Promise<T> {
  // Another window of the app may save the same folder; tests have no Web Locks.
  if (typeof navigator === 'undefined' || !('locks' in navigator)) return work()
  return navigator.locks.request(`kalka-folder:${folder}`, work)
}

/**
 * Runs `work` once nothing else reads or saves the Kalka folder, in any window. Opening a folder
 * while a save was in it took the save's files for what a crash had left, and removed them.
 */
export function withFolder<T>(folder: string, work: () => Promise<T>): Promise<T> {
  const before = lastWork.get(folder) ?? Promise.resolve()
  const result = before.then(() => inAnyWindow(folder, work))
  const settled = result
    .catch(() => undefined)
    .finally(() => {
      if (lastWork.get(folder) === settled) lastWork.delete(folder)
    })
  lastWork.set(folder, settled)
  return result
}
