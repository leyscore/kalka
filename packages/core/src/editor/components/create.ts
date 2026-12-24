import { slotPropertyId, type NodeType, type SceneNode } from '@kalka/scene-graph'

import { newLayerDefaults } from '#core/editor/shapes/defaults'

/** Containers Figma makes a component of as they are; it puts one around any other layer. */
const CONTAINERS: ReadonlySet<NodeType> = new Set(['FRAME', 'GROUP'])

/** A slot is wrapped too: it stays the frame that instances of its component fill. */
export const becomesComponent = (layer: SceneNode) =>
  CONTAINERS.has(layer.type) && !slotPropertyId(layer)

/** What a component put around layers looks like, and its name when it holds a single one. */
export function componentWrapProps([first, ...others]: readonly SceneNode[]): Partial<SceneNode> {
  const look = newLayerDefaults('COMPONENT')
  return others.length > 0 ? look : { ...look, name: first.name }
}
