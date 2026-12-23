import { readKalkaSnapshot } from '@/app/document/recovery/snapshot-file'
import type { EditorStore } from '@/app/editor/active-store'

import { readCheckpoint, type CheckpointMeta } from './store'
import { loadPagesToCompare, unreadIn } from './unread-pages'

/** A version kept on this device, read as a document whose other pages load when opened. */
export async function readCheckpointGraph(checkpoint: CheckpointMeta) {
  const bytes = await readCheckpoint(checkpoint.id)
  if (!bytes) throw new Error('This version is no longer on this device.')
  const kalka = await readKalkaSnapshot(bytes)
  if (kalka) return kalka
  const { readFigFile } = await import('@kalka/core/io/formats/fig')
  return readFigFile(new File([new Uint8Array(bytes)], 'version.fig'), { populate: 'first-page' })
}

/** A version read to compare with the document it was kept of. */
export async function readCheckpointToCompare(store: EditorStore, checkpoint: CheckpointMeta) {
  const version = await readCheckpointGraph(checkpoint)
  loadPagesToCompare(store.graph, version, unreadIn(store.graph, checkpoint.id))
  return version
}
