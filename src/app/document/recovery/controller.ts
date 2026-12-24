import { watch } from 'vue'

import { holdLiveRecovery } from '@/app/document/recovery/live'
import { getRecoveryStore, type RecoveryStore } from '@/app/document/recovery/store'
import { createGestureRest } from '@/app/runtime/gesture-rest'
import { createLatestRunner } from '@/app/runtime/latest'
import { createTaskQueue } from '@/app/runtime/mutex'
import { randomUUID } from '@/app/runtime/uuid'

export interface DocumentRecoveryOptions {
  documentName: () => string
  /** A counter that grows with each edit, but not when layout or fonts move things. */
  revision: () => number
  /** The document as it is, as a file. */
  build: () => Promise<Uint8Array>
  /**
   * Whether something else holds every edit, such as autosave writing the document's own file. A
   * document with a file but autosave off still needs snapshots: a crash would lose every edit
   * since its last save.
   */
  isKeptElsewhere: () => boolean
  /** The file a restored snapshot saves back to; null for a document without one. */
  sourcePath?: () => string | null
  isEnabled?: () => boolean
  store?: RecoveryStore
  recoveryId?: string
}

/** A snapshot waits this long after the last edit, and this long at most after the first. */
const QUIET_MS = 1000
const MAX_WAIT_MS = 10_000
/** A snapshot that comes due during a gesture waits for its end, this long at most. */
const GESTURE_WAIT_MS = 5000
/**
 * How many times what the last snapshot cost to build the next one waits. Building one holds the
 * app still, three seconds for a hundred thousand layers, so while an agent writes screen after
 * screen snapshots take a twentieth of the time at most. A document that builds in under half a
 * second is snapshot as often as before.
 */
const COST_RATIO = 20

/** When the last snapshot was built and how long that took, in milliseconds. */
export interface SnapshotCost {
  builtAt: number
  tookMs: number
}

/**
 * How long a snapshot of an edit made now waits, given when the oldest edit it holds was made and
 * what the last one cost; all times in milliseconds.
 */
export function snapshotWait(now: number, oldestEdit: number, last: SnapshotCost | null): number {
  const quiet = Math.min(now + QUIET_MS, oldestEdit + MAX_WAIT_MS)
  const affordable = last ? last.builtAt + last.tookMs * COST_RATIO : 0
  return Math.max(quiet, affordable, now) - now
}

/**
 * Keeps a snapshot of what a crash would lose of an open document, and drops it once the document
 * is saved. Whatever touches the store waits its turn, and a snapshot that lost its reason while
 * it was built is not written.
 */
export function createDocumentRecovery(options: DocumentRecoveryOptions) {
  const { documentName, revision, build, isKeptElsewhere } = options
  const { sourcePath = () => null, isEnabled = () => true, store = getRecoveryStore() } = options
  const inTurn = createTaskQueue()
  let id = options.recoveryId ?? randomUUID()
  // Another window or tab never offers this document's snapshot while it is open here.
  let releaseLive = holdLiveRecovery(id)
  /** Nothing up to this revision is at risk: it is saved, or in a snapshot. */
  let safeRevision = revision()
  /** The revision of the snapshot the store has. */
  let keptRevision: number | null = null
  let lastCost: SnapshotCost | null = null

  let disposed = false

  const isAtRisk = (at: number) =>
    !disposed && at > safeRevision && isEnabled() && !isKeptElsewhere()

  async function keep(): Promise<void> {
    const at = revision()
    if (!isAtRisk(at)) return
    const started = performance.now()
    const figBytes = await build()
    const builtAt = performance.now()
    lastCost = { builtAt, tookMs: builtAt - started }
    // Saved, discarded, closed or turned off meanwhile.
    if (!isAtRisk(at)) return
    await store.write({ id, documentName: documentName(), figBytes, sourcePath: sourcePath() })
    keptRevision = at
    safeRevision = Math.max(safeRevision, at)
  }

  /** Drops the snapshot, unless it holds edits made after `upTo`. */
  function drop(upTo: number): Promise<void> {
    return inTurn(async () => {
      if (keptRevision !== null && keptRevision > upTo) return
      await store.remove(id)
      keptRevision = null
    })
  }

  function warn(error: unknown): void {
    console.warn('[Recovery] Snapshot failed:', error)
  }

  const snapshots = createLatestRunner(() => inTurn(keep), warn)

  let timer: ReturnType<typeof setTimeout> | undefined
  let oldestEdit: number | null = null
  const atRest = createGestureRest(() => {
    snapshots.run().catch(warn)
  }, GESTURE_WAIT_MS)

  function keepSoon(): void {
    const now = performance.now()
    oldestEdit ??= now
    clearTimeout(timer)
    timer = setTimeout(
      () => {
        oldestEdit = null
        atRest.run()
      },
      snapshotWait(now, oldestEdit, lastCost)
    )
  }

  const stopFollowing = [
    watch(revision, keepSoon),
    // What was edited while recovery was off is not kept until the next edit.
    watch(
      isEnabled,
      (enabled) => {
        safeRevision = revision()
        if (!enabled) drop(safeRevision).catch(warn)
      },
      { flush: 'sync' }
    )
  ]

  return {
    /** The ID its snapshot is kept under. */
    id: () => id,
    /** Keeps what is at risk now. */
    keepNow: snapshots.run,
    /** The document is saved as it was at `saved`: a snapshot no newer than that goes. */
    release(saved: number): Promise<void> {
      safeRevision = Math.max(safeRevision, saved)
      return drop(saved)
    },
    /** Forgets the document's edits, as when it closes without saving. */
    discard: (): Promise<void> => {
      safeRevision = revision()
      return drop(safeRevision)
    },
    /** Goes on under the ID of a snapshot that holds the document as it is, just restored. */
    adopt(snapshotId: string): Promise<void> {
      safeRevision = revision()
      const adoptedRevision = safeRevision
      return inTurn(async () => {
        keptRevision = adoptedRevision
        if (snapshotId === id) return
        const previous = id
        id = snapshotId
        releaseLive()
        releaseLive = holdLiveRecovery(id)
        await store.remove(previous)
      })
    },
    dispose(): void {
      disposed = true
      snapshots.stop()
      clearTimeout(timer)
      atRest.cancel()
      for (const stop of stopFollowing) stop()
      releaseLive()
    }
  }
}
