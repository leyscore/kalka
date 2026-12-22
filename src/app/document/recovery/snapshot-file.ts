import type { SceneGraph } from '@kalka/scene-graph'

/**
 * The document as recovery keeps it: a `.fig`, or a `.kalka` when the `.fig` cannot be written.
 * What stops one writer rarely stops the other, and recovery is all that holds a draft.
 */
export async function writeSnapshotFile(
  graph: SceneGraph,
  writeFig: () => Promise<Uint8Array>
): Promise<Uint8Array> {
  try {
    return await writeFig()
  } catch (error) {
    console.warn('[Recovery] Could not write a .fig snapshot, keeping a .kalka one:', error)
    const { writeKalkaArchive } = await import('@kalka/core/io/formats/kalka')
    return writeKalkaArchive(graph)
  }
}

/** The document a snapshot keeps as a `.kalka`, or null when it is a `.fig`. */
export async function readKalkaSnapshot(bytes: Uint8Array): Promise<SceneGraph | null> {
  const { isKalkaArchive, readKalkaArchive } = await import('@kalka/core/io/formats/kalka')
  return isKalkaArchive(bytes) ? readKalkaArchive(bytes) : null
}
