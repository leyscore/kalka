import type { SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'

import { IMAGE_SHAPES, pixelsOf, type ImageShape } from './shapes'

/** The place in the design an image is for: a layer that shows nothing else, which it fills. */
export type Spot = Pick<SceneNode, 'id' | 'name' | 'width' | 'height'>

const PLAIN_SHAPES: ReadonlySet<SceneNode['type']> = new Set([
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'ELLIPSE'
])

/** The selected layer when it is alone and an image can fill it without covering anything. */
export function selectedSpot({ graph, state }: Pick<EditorStore, 'graph' | 'state'>): Spot | null {
  const [id, ...others] = state.selectedIds
  const layer = id && others.length === 0 ? graph.getNode(id) : undefined
  if (!layer || layer.locked) return null
  const isEmptyFrame = layer.type === 'FRAME' && graph.getChildren(layer.id).length === 0
  if (!isEmptyFrame && !PLAIN_SHAPES.has(layer.type)) return null
  const { name, width, height } = layer
  return { id: layer.id, name, width, height }
}

/** The shape that loses the least of itself when it covers `size`. */
export function nearestShape({ width, height }: Size): ImageShape {
  const wanted = Math.log(width / Math.max(height, 1))
  const distance = (shape: ImageShape) => {
    const pixels = pixelsOf(shape)
    return Math.abs(Math.log(pixels.width / pixels.height) - wanted)
  }
  return IMAGE_SHAPES.reduce((best, shape) => (distance(shape) < distance(best) ? shape : best))
}

/** Fills the spot with the image, in one undo step; false when the image cannot be read. */
export async function fillSpot(
  store: EditorStore,
  { id }: Spot,
  image: Uint8Array<ArrayBuffer>
): Promise<boolean> {
  const readable = await createImageBitmap(new Blob([image])).catch(() => null)
  if (!readable) return false
  readable.close()
  const fill = store.coveringImage(image)
  store.updateNodeWithUndo(id, { fills: [fill] }, 'Generate image')
  return true
}
