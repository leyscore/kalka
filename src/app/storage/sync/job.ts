import { randomHex, randomIndex } from '@kalka/scene-graph/random'

/** One thing left to do in the workspace. Saved under these names, like `DocumentRow`. */
export interface SyncJob {
  id: string
  canvasId: string
  /** Pictures and deletions are only queued by earlier versions; theirs are still carried out. */
  type: 'putCanvas' | 'putThumb' | 'deleteCanvas'
  /** Which save of the document an upload is for. */
  revision: number
  createdAt: number
  attempts: number
  nextAttemptAt: number
}

/** When a job that only a person can unblock is tried next. */
export const NOT_BEFORE_REPAIRED = Number.MAX_SAFE_INTEGER

const MOST_ATTEMPTS = 8
const FIRST_WAIT_MS = 1_500
const LONGEST_WAIT_MS = 60_000
const SHORTEST_WAIT_MS = 250

export function newJob(
  type: SyncJob['type'],
  canvasId: string,
  revision: number,
  now = Date.now()
): SyncJob {
  return {
    id: randomHex(8),
    canvasId,
    type,
    revision,
    createdAt: now,
    attempts: 0,
    nextAttemptAt: now
  }
}

/** The queue with one more job, less those it makes pointless: the same work for older saves. */
export function queued(jobs: readonly SyncJob[], job: SyncJob): SyncJob[] {
  const pointless = (other: SyncJob) =>
    other.canvasId === job.canvasId &&
    other.type === job.type &&
    (job.type !== 'putCanvas' || other.revision < job.revision)
  return [...jobs.filter((other) => !pointless(other)), job]
}

/** How long until a job is due; null when each one waits for a person. */
export function untilNextAttempt(jobs: readonly SyncJob[], now = Date.now()): number | null {
  const next = Math.min(NOT_BEFORE_REPAIRED, ...jobs.map(({ nextAttemptAt }) => nextAttemptAt))
  return next === NOT_BEFORE_REPAIRED ? null : Math.max(SHORTEST_WAIT_MS, next - now)
}

/** Twice as long after each failure, and a little more, so that devices do not all come back at once. */
function waitAfter(attempts: number): number {
  const wait = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** (attempts - 1))
  return wait + randomIndex(wait / 5)
}

/** The workspace is not set up here, which no number of attempts changes. */
export class StorageSyncBlockedError extends Error {
  override readonly name = 'StorageSyncBlockedError'
}

/** Refusals that the same keys will meet again, in the words of the services. */
const REFUSED = /40[13]|access denied|invalid access key|not configured/i

/**
 * When to try a job again after a failure, or null to give it up. Only a picture is ever given
 * up: a save someone made stays queued until the connection is repaired.
 */
export function afterFailure(job: SyncJob, error: unknown, now = Date.now()): SyncJob | null {
  if (error instanceof StorageSyncBlockedError) {
    return { ...job, nextAttemptAt: NOT_BEFORE_REPAIRED }
  }
  const attempts = job.attempts + 1
  const refused = error instanceof Error && REFUSED.test(error.message)
  if (!refused && attempts < MOST_ATTEMPTS) {
    return { ...job, attempts, nextAttemptAt: now + waitAfter(attempts) }
  }
  return job.type === 'putThumb' ? null : { ...job, attempts, nextAttemptAt: NOT_BEFORE_REPAIRED }
}
