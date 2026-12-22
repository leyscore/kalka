import type { Component } from 'vue'
import IconEllipse from '~icons/hugeicons/circle'
import IconVariants from '~icons/hugeicons/component'
import IconComponent from '~icons/hugeicons/diamond'
import IconFrame from '~icons/hugeicons/frame'
import IconGridLayout from '~icons/hugeicons/grid3x3'
import IconGroup from '~icons/hugeicons/group'
import IconMask from '~icons/hugeicons/layer-mask-01'
import IconRowLayout from '~icons/hugeicons/layout-3-column'
import IconSection from '~icons/hugeicons/layout-grid'
import IconLine from '~icons/hugeicons/minus'
import IconPath from '~icons/hugeicons/pen-tool-01'
import IconColumnLayout from '~icons/hugeicons/rows-3'
import IconIconFrame from '~icons/hugeicons/smile'
import IconRectangle from '~icons/hugeicons/square'
import IconSlot from '~icons/hugeicons/square-dashed'
import IconStar from '~icons/hugeicons/star'
import IconPolygon from '~icons/hugeicons/triangle'
import IconText from '~icons/hugeicons/type'

import { readIcon, slotPropertyId, type SceneNode } from '@kalka/scene-graph'

export { IconFrame, IconGroup, IconSection }

const TYPE_ICONS = new Map<string, Component>([
  ['FRAME', IconFrame],
  ['GROUP', IconGroup],
  ['SECTION', IconSection],
  ['COMPONENT', IconComponent],
  ['INSTANCE', IconComponent],
  ['COMPONENT_SET', IconVariants],
  ['TEXT', IconText],
  ['RECTANGLE', IconRectangle],
  ['ELLIPSE', IconEllipse],
  ['POLYGON', IconPolygon],
  ['STAR', IconStar],
  ['LINE', IconLine],
  ['VECTOR', IconPath]
])

const LAYOUT_ICONS = new Map<string, Component>([
  ['HORIZONTAL', IconRowLayout],
  ['VERTICAL', IconColumnLayout],
  ['GRID', IconGridLayout]
])

/** What a layer's icon depends on. */
export interface LayerLook {
  type: string
  layoutMode: string
  mask?: boolean
  /** A frame that a component leaves for others to fill. */
  slot?: boolean
  /** A frame that holds an icon from the icon picker. */
  icon?: boolean
}

function frameIcon({ layoutMode, icon }: LayerLook): Component {
  return icon ? IconIconFrame : (LAYOUT_ICONS.get(layoutMode) ?? IconFrame)
}

/** The icon of a layer: what it does, for a mask or a slot, before what it is. */
export function layerIcon(layer: LayerLook): Component {
  if (layer.mask) return IconMask
  if (layer.slot) return IconSlot
  if (layer.type === 'FRAME') return frameIcon(layer)
  return TYPE_ICONS.get(layer.type) ?? IconRectangle
}

/**
 * The icon of a layer in the document. It reads only the fields the icon depends on: through a
 * reactive layer, a drag that moves it then has no icon to draw again.
 */
export function sceneLayerIcon(node: SceneNode): Component {
  const { type, layoutMode, isMask: mask } = node
  return layerIcon({
    type,
    layoutMode,
    mask,
    slot: !!slotPropertyId(node),
    icon: !!readIcon(node)
  })
}

/** Whether a layer is a component, its set of variants or a copy of it, which show in purple. */
export function isComponentLayer({ type }: { type: string }): boolean {
  return type === 'COMPONENT' || type === 'COMPONENT_SET' || type === 'INSTANCE'
}
