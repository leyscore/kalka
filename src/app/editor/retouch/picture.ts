import type { Fill, SceneNode } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

/** The image a layer shows on top, and where it is among its fills. */
export interface LayerPicture extends Pick<SceneNode, 'id' | 'name'> {
  fill: number
  hash: string
}

type OpenDocument = Pick<EditorStore, 'graph' | 'state'>

export function pictureOf(node: SceneNode | undefined): LayerPicture | null {
  if (!node || node.locked) return null
  const fill = node.fills.findLastIndex(({ visible }) => visible)
  const paint = fill === -1 ? undefined : node.fills[fill]
  if (paint?.type !== 'IMAGE' || !paint.imageHash) return null
  return { id: node.id, name: node.name, fill, hash: paint.imageHash }
}

/** The picture of the one layer selected, when the document can be edited and holds its file. */
export function selectedPicture({ graph, state }: OpenDocument): LayerPicture | null {
  const [id, ...others] = state.selectedIds
  if (!id || others.length > 0 || state.viewOnly) return null
  const picture = pictureOf(graph.getNode(id))
  return picture && graph.images.has(picture.hash) ? picture : null
}

export function bytesOf({ graph }: Pick<EditorStore, 'graph'>, { hash }: LayerPicture): Uint8Array {
  const bytes = graph.images.get(hash)
  if (!bytes) throw new Error('The image is not in the document')
  return bytes
}

/**
 * Puts another image in place of a layer's, in one undo step: it is cropped, fitted and adjusted
 * as the one before. The document stayed open to edits meanwhile, so it must still be there.
 */
export function replacePicture(
  store: EditorStore,
  { id, fill: index, hash }: LayerPicture,
  bytes: Uint8Array,
  { label, change }: { label: string; change?: (paint: Fill) => Partial<Fill> }
): void {
  const node = store.graph.getNode(id)
  if (node?.fills[index]?.imageHash !== hash) {
    throw new Error('The image changed before the new one was ready')
  }
  const imageHash = store.storeImage(bytes)
  const fills = node.fills.map((paint, at) =>
    at === index ? { ...paint, imageHash, ...change?.(paint) } : paint
  )
  store.updateNodeWithUndo(id, { fills }, label)
}
