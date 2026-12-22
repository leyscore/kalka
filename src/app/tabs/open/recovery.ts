import {
  getRecoveryStore,
  type RecoverySnapshot,
  type RecoverySnapshotMeta
} from '@/app/document/recovery'
import { draftsPersist } from '@/app/document/recovery/drafts'
import { liveRecoveryIds } from '@/app/document/recovery/live'
import { readKalkaSnapshot } from '@/app/document/recovery/snapshot-file'

import { sessionToOpenIn } from '../start'
import { failLoad, figFile, readFig, showDocument } from './show'

/** Snapshots to recover: those no open document holds, in this window or another one. */
export async function listRecoverySnapshots(): Promise<RecoverySnapshotMeta[]> {
  const [kept, live] = await Promise.all([getRecoveryStore().list(), liveRecoveryIds()])
  return kept.filter(({ id }) => !live.has(id))
}

/** Removes a recovery snapshot and returns what it held, which `keepRecoverySnapshot` puts back. */
export async function discardRecoverySnapshot(id: string): Promise<RecoverySnapshot | null> {
  const recovery = getRecoveryStore()
  const held = await recovery.read(id)
  await recovery.remove(id)
  return held
}

/** Puts a discarded recovery snapshot back. */
export async function keepRecoverySnapshot(snapshot: RecoverySnapshot): Promise<void> {
  const { id, documentName, figBytes, sourcePath } = snapshot
  await getRecoveryStore().write({ id, documentName, figBytes, sourcePath })
}

/** Opens what recovery kept, in Home's tab or one of its own, as it was before the app went. */
export async function restoreRecoverySnapshot(id: string): Promise<void> {
  const snapshot = await getRecoveryStore().read(id)
  if (!snapshot) throw new Error('Recovery snapshot is no longer available')
  const { documentName: name, figBytes, sourcePath } = snapshot

  const { store } = sessionToOpenIn()
  const load = store.preparationController.begin({ kind: 'recovery-restore', subject: name })
  try {
    load.update({ phase: 'reading', detail: name })
    const file = figFile(name, figBytes)
    load.update({ phase: 'decoding', detail: name })
    const graph = (await readKalkaSnapshot(figBytes)) ?? (await readFig(file, load.signal))
    await showDocument(store, graph, {
      load,
      async bindSource() {
        store.state.documentName = name
        // The document goes back to its file, still unsaved, so saving does not ask where.
        if (sourcePath) store.setPlannedFilePath(sourcePath)
        // A draft recovery keeps is where it lives: reopening it changes nothing.
        await store.adoptRecoverySnapshot(id, Boolean(sourcePath) || !draftsPersist.value)
      }
    })
    load.complete()
  } catch (error) {
    failLoad(load, 'decode-failed', error)
    throw error
  }
}
