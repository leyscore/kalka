import { watchDebounced } from '@vueuse/core'
import { watch, type WatchHandle } from 'vue'

import { holdLiveRecovery } from '@/app/document/recovery/live'
import { getRecoveryStore } from '@/app/document/recovery/store'
import type { RecoveryStore } from '@/app/document/recovery/types'
import { createCanvasId } from '@/app/storage/id'

interface DocumentRecoveryOptions {
  state: { documentName: string }
  /** The document's content revision; rendering and layout do not advance it. */
  version: () => number
  buildFigFile: () => Promise<Uint8Array> | Uint8Array
  /**
   * Whether autosave keeps the document's file up to date, so there is nothing to recover. A
   * document with a file but autosave off still needs snapshots: a crash would lose every edit
   * since its last save.
   */
  isAutosaved: () => boolean
  /** The file a restored snapshot saves back to; null for a document without one. */
  sourcePath?: () => string | null
  isEnabled?: () => boolean
  store?: RecoveryStore
  recoveryId?: string
}

export interface DocumentRecoveryController {
  getRecoveryId(): string
  adoptRecoverySnapshot(id: string): Promise<void>
  persistNow(): Promise<void>
  markProtectedVersion(version: number): Promise<void>
  discardRecovery(): Promise<void>
  disposeRecovery(): void
}

/** A snapshot waits this long after the last edit, and at most `SNAPSHOT_MAX_WAIT_MS`. */
const SNAPSHOT_DEBOUNCE_MS = 3000
const SNAPSHOT_MAX_WAIT_MS = 10_000
/**
 * How many times the time the last snapshot took to build the next one waits after it. Building
 * one holds the app still, three seconds for a hundred thousand layers, so while an agent
 * writes screen after screen snapshots take a twentieth of the time at most. A document that
 * builds in under half a second is snapshot as often as before.
 */
const SNAPSHOT_COST_RATIO = 20

/**
 * How long the next snapshot waits, given when the last one was built, how long that took, and
 * the time now, all in milliseconds; zero for the first one.
 */
export function snapshotDelay(lastBuiltAt: number, lastBuildMs: number, now: number): number {
  if (lastBuiltAt === 0) return 0
  return Math.max(0, lastBuiltAt + lastBuildMs * SNAPSHOT_COST_RATIO - now)
}

export function createDocumentRecovery({
  state,
  version: currentVersion,
  buildFigFile,
  isAutosaved,
  sourcePath = () => null,
  isEnabled = () => true,
  store = getRecoveryStore(),
  recoveryId = createCanvasId()
}: DocumentRecoveryOptions): DocumentRecoveryController {
  let id = recoveryId
  // Another window or tab never offers this document's snapshot while it is open here.
  let releaseLive = holdLiveRecovery(id)
  let protectedVersion = currentVersion()
  let persistedVersion: number | null = null
  let requestedVersion = protectedVersion
  let lifecycleGeneration = 0
  let writing: Promise<void> | null = null
  let cleanup: Promise<void> = Promise.resolve()
  let disposed = false
  let lastBuildMs = 0
  let lastBuiltAt = 0
  let deferred: ReturnType<typeof setTimeout> | null = null

  async function runWrites(generation: number): Promise<void> {
    if (disposed || generation !== lifecycleGeneration || !isEnabled()) return
    if (isAutosaved() || requestedVersion === protectedVersion) return
    const version = requestedVersion
    const started = performance.now()
    const bytes = await buildFigFile()
    lastBuiltAt = performance.now()
    lastBuildMs = lastBuiltAt - started
    if (generation !== lifecycleGeneration || isAutosaved() || !isEnabled()) return
    await store.write({
      id,
      documentName: state.documentName,
      figBytes: bytes,
      sourcePath: sourcePath()
    })
    persistedVersion = version
    if (generation !== lifecycleGeneration) return
    protectedVersion = version
    if (requestedVersion !== version) await runWrites(generation)
  }

  async function persistNow(): Promise<void> {
    await cleanup
    if (disposed || isAutosaved() || !isEnabled()) return
    requestedVersion = currentVersion()
    if (requestedVersion === protectedVersion) return
    if (!writing) {
      const generation = lifecycleGeneration
      writing = runWrites(generation).finally(() => {
        writing = null
      })
    }
    await writing
  }

  function snapshot(): void {
    void persistNow().catch((error) => console.warn('[Recovery] Snapshot failed:', error))
  }

  /** Snapshots now, or once the last snapshot's cost has been spread over long enough. */
  function snapshotWhenAffordable(): void {
    if (deferred !== null) return
    const wait = snapshotDelay(lastBuiltAt, lastBuildMs, performance.now())
    if (wait === 0) {
      snapshot()
      return
    }
    deferred = setTimeout(() => {
      deferred = null
      snapshot()
    }, wait)
  }

  const stopVersionWatch: WatchHandle = watchDebounced(currentVersion, snapshotWhenAffordable, {
    debounce: SNAPSHOT_DEBOUNCE_MS,
    maxWait: SNAPSHOT_MAX_WAIT_MS
  })

  const stopEnabledWatch: WatchHandle = watch(
    isEnabled,
    (enabled) => {
      if (enabled) {
        protectedVersion = currentVersion()
        requestedVersion = currentVersion()
        return
      }
      lifecycleGeneration++
      const cleanupGeneration = lifecycleGeneration
      const snapshotId = id
      requestedVersion = currentVersion()
      protectedVersion = currentVersion()
      const activeWrite = writing
      cleanup = cleanup
        .then(async () => {
          await activeWrite
          await store.remove(snapshotId)
          if (cleanupGeneration === lifecycleGeneration) persistedVersion = null
          return undefined
        })
        .catch((error) => console.warn('[Recovery] Failed to disable recovery:', error))
    },
    { flush: 'sync' }
  )

  async function invalidateActiveWrite(): Promise<void> {
    lifecycleGeneration++
    await Promise.all([writing, cleanup])
  }

  return {
    getRecoveryId: () => id,
    async adoptRecoverySnapshot(nextId) {
      const previousId = id
      await invalidateActiveWrite()
      id = nextId
      if (previousId !== nextId) {
        releaseLive()
        releaseLive = holdLiveRecovery(nextId)
      }
      // The adopted snapshot holds the document as it is now.
      const version = currentVersion()
      protectedVersion = version
      persistedVersion = version
      requestedVersion = version
      disposed = false
      if (previousId !== nextId) await store.remove(previousId)
    },
    persistNow,
    async markProtectedVersion(version) {
      // Protected at once, so a snapshot requested meanwhile does not write what is saved.
      const invalidated = invalidateActiveWrite()
      protectedVersion = version
      requestedVersion = currentVersion()
      await invalidated
      if (persistedVersion == null || persistedVersion <= version) {
        await store.remove(id)
        persistedVersion = null
      }
    },
    async discardRecovery() {
      await invalidateActiveWrite()
      protectedVersion = currentVersion()
      persistedVersion = null
      requestedVersion = currentVersion()
      await store.remove(id)
    },
    disposeRecovery() {
      disposed = true
      releaseLive()
      lifecycleGeneration++
      stopVersionWatch()
      stopEnabledWatch()
      if (deferred !== null) clearTimeout(deferred)
      deferred = null
    }
  }
}
