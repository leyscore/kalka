import { readIcon, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** What the Design panel is about: the Frame tool's sizes, several layers, one layer or the page. */
export type DesignPanelSubject = 'presets' | 'layers' | 'layer' | 'page'

export function designPanelSubject(
  tool: string,
  selected: number,
  hasLayer: boolean
): DesignPanelSubject {
  // The Frame tool offers its sizes whatever is selected, as in Figma.
  if (tool === 'FRAME') return 'presets'
  if (selected > 1) return 'layers'
  return hasLayer ? 'layer' : 'page'
}

/** What a selected layer is, as far as the choice of its sections and actions goes. */
export interface LayerTraits {
  /** A main component or a set of variants. */
  main: boolean
  instance: boolean
  text: boolean
  /** A set of variants, or one of them. */
  variants: boolean
  /** The component whose usage the panel tells: a variant shares its set's. */
  usageId: string
  /** A frame that screen sizes apply to, which an icon is not. */
  sizable: boolean
  /** A top-level frame of a page: a screen, which live tweaks restyle as a whole. */
  screen: boolean
  /** Its type can be changed for another kind of container. */
  convertible: boolean
}

export function layerTraits(graph: Pick<SceneGraph, 'getNode'>, layer: SceneNode): LayerTraits {
  const { type } = layer
  const parent = layer.parentId ? graph.getNode(layer.parentId) : undefined
  const inSet = parent?.type === 'COMPONENT_SET'
  const sizable = type === 'FRAME' && !readIcon(layer)
  return {
    main: type === 'COMPONENT' || type === 'COMPONENT_SET',
    instance: type === 'INSTANCE',
    text: type === 'TEXT',
    variants: type === 'COMPONENT_SET' || (type === 'COMPONENT' && inSet),
    usageId: parent && inSet ? parent.id : layer.id,
    sizable,
    screen: sizable && parent?.type === 'CANVAS',
    convertible: type === 'FRAME' || type === 'GROUP' || type === 'SECTION'
  }
}

const FRAMES = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'])

/** Figma offers layout guides while every selected layer is a frame. */
export function takeLayoutGuides(layers: readonly Pick<SceneNode, 'type'>[]): boolean {
  return layers.length > 0 && layers.every((layer) => FRAMES.has(layer.type))
}
