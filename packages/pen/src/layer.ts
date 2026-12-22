import type { LayoutMode, NodeType } from '@kalka/scene-graph'

import type { PenNode } from './document'
import { layoutFields, layoutModeOf, paddingFields, placementFields } from './layout'
import { lookFields, type LayerFields } from './paint'
import { isTextNode, nodeSize } from './size'
import { textFields } from './text'
import type { PenVariables } from './variables'
import { pathNetwork } from './vector'

const LAYER_TYPES = new Map<string, NodeType>([
  ['rectangle', 'RECTANGLE'],
  ['ellipse', 'ELLIPSE'],
  ['text', 'TEXT'],
  ['icon_font', 'TEXT'],
  ['path', 'VECTOR'],
  ['ref', 'INSTANCE']
])

function layerType({ type, reusable }: PenNode): NodeType {
  if (type === 'frame' && reusable) return 'COMPONENT'
  return LAYER_TYPES.get(type) ?? 'FRAME'
}

function defaultName({ type, iconFontName }: PenNode): string {
  return type === 'icon_font' ? (iconFontName ?? 'Icon') : type
}

/** A node as the layer to create for it, in a container that lays out its children this way. */
export function convertNode(
  node: PenNode,
  container: LayoutMode,
  variables: PenVariables
): { type: NodeType; fields: LayerFields } {
  const mode = layoutModeOf(node)
  const size = nodeSize(node, mode !== 'NONE', variables)
  const look = lookFields(node, variables)
  const text = isTextNode(node) ? textFields(node, container, variables) : {}
  const fields: LayerFields = {
    id: node.id,
    name: node.name ?? defaultName(node),
    x: node.x ?? 0,
    y: node.y ?? 0,
    width: size.width.value,
    height: size.height.value,
    visible: node.enabled !== false,
    opacity: node.opacity ?? 1,
    rotation: node.rotation ?? 0,
    flipX: node.flipX ?? false,
    flipY: node.flipY ?? false,
    clipsContent: node.clip ?? false,
    ...layoutFields(node, mode, size, variables),
    ...paddingFields(node.padding, variables),
    ...placementFields(container, size),
    ...look,
    ...text,
    boundVariables: { ...look.boundVariables, ...text.boundVariables }
  }
  if (!node.children?.length) {
    if (size.width.whenEmpty !== undefined) fields.minWidth = size.width.whenEmpty
    if (size.height.whenEmpty !== undefined) fields.minHeight = size.height.whenEmpty
  }
  if (node.type === 'path' && node.geometry)
    fields.vectorNetwork = pathNetwork(node.geometry, size.width.value, size.height.value)
  return { type: layerType(node), fields }
}
