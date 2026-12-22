import { untilNextAttempt, type SyncJob } from './job'
import type { SyncQueue } from './queue'

/** Between two looks at a queue that nothing can be done about right now. */
const LOOK_AGAIN_MS = 5_000

interface SyncWorkerOptions {
  queue: SyncQueue
  /** Does one job, or decides what becomes of it. Must leave it out of the queue or not due. */
  work: (job: SyncJob) => Promise<void>
  isOnline: () => boolean
}

/**
 * Works through the queue one job at a time, since documents are large, and sleeps until the next
 * one is due. Answers a function that wakes it, which can be called at any time and as often as
 * wanted.
 */
export function createSyncWorker({ queue, work, isOnline }: SyncWorkerOptions) {
  let calls = 0
  let working = false
  let alarm: ReturnType<typeof setTimeout> | undefined

  function sleep(ms: number): void {
    clearTimeout(alarm)
    alarm = setTimeout(() => void wake(), ms)
  }

  async function workOff(): Promise<void> {
    for (;;) {
      const jobs = await queue.list()
      if (jobs.length > 0 && !isOnline()) return sleep(LOOK_AGAIN_MS)
      const due = jobs.find(({ nextAttemptAt }) => nextAttemptAt <= Date.now())
      if (!due) {
        const wait = untilNextAttempt(jobs)
        return wait === null ? undefined : sleep(wait)
      }
      await work(due)
    }
  }

  async function wake(): Promise<void> {
    calls++
    if (working) return
    working = true
    try {
      let answered: number
      // A job queued just after the last look would otherwise wait for the next one.
      do {
        answered = calls
        await workOff()
      } while (calls !== answered)
    } catch (error) {
      console.warn('[Storage sync] Could not work through the queue:', error)
      sleep(LOOK_AGAIN_MS)
    } finally {
      working = false
    }
  }

  return wake
}
