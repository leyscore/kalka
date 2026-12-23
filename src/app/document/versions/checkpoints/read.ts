import { readCheckpoint, type CheckpointMeta } from './store'

/** A version kept on this device, read as a document. */
export async function readCheckpointGraph(checkpoint: CheckpointMeta) {
  const bytes = await readCheckpoint(checkpoint.id)
  if (!bytes) throw new Error('This version is no longer on this device.')
  const { readKalkaArchive } = await import('@kalka/core/io/formats/kalka')
  return readKalkaArchive(bytes)
}
