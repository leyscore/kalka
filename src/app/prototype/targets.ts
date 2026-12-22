import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** What an interaction can act on: the screens, variants, layers and videos a page offers. */

export interface TargetOption {
  value: string
  label: string
}

const SCREEN_TYPES: ReadonlySet<SceneNode['type']> = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE'
])

/** How many layers of a screen the Scroll to list offers at most. */
const MAX_SCROLL_TARGETS = 200

/** Whether a layer can be a screen, scroll or open as an overlay. */
export const isScreenType = (node: SceneNode): boolean => SCREEN_TYPES.has(node.type)

/** The page's own frames, which are its screens. */
export function pageScreens(graph: SceneGraph, pageId: string): SceneNode[] {
  return graph.getChildren(pageId).filter(isScreenType)
}

/** The set whose variant a layer is, or shows as an instance, through nested instances. */
function variantSetOf(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  let main: SceneNode | undefined = layer
  while (main?.type === 'INSTANCE' && main.componentId) main = graph.getNode(main.componentId)
  const parent = main?.parentId ? graph.getNode(main.parentId) : undefined
  return parent?.type === 'COMPONENT_SET' ? parent : undefined
}

/** The variants an action on a layer can change it, or the instance around it, to. */
export function variantsAround(graph: SceneGraph, layerId: string): SceneNode[] {
  const sets = new Set<SceneNode>()
  graph.closest(layerId, (layer) => {
    const set = variantSetOf(graph, layer)
    if (set) sets.add(set)
    return false
  })
  return [...sets].flatMap((set) =>
    graph.getChildren(set.id).filter(({ type }) => type === 'COMPONENT')
  )
}

function* layersBelow(graph: SceneGraph, parentId: string): Generator<SceneNode> {
  for (const child of graph.getChildren(parentId)) {
    yield child
    yield* layersBelow(graph, child.id)
  }
}

/** The layers of the screen around a layer, outermost first, that scrolling can bring into view. */
export function scrollTargets(graph: SceneGraph, pageId: string, layerId: string): SceneNode[] {
  const screen = graph.closest(layerId, ({ parentId }) => parentId === pageId)
  const found: SceneNode[] = []
  if (!screen) return found
  for (const layer of layersBelow(graph, screen.id)) {
    found.push(layer)
    if (found.length === MAX_SCROLL_TARGETS) break
  }
  return found
}

/** The page's layers with a video paint. */
export function videoLayers(graph: SceneGraph, pageId: string): SceneNode[] {
  const found: SceneNode[] = []
  for (const layer of graph.nodesSetting('fills'))
    if (layer.fills.some(({ type }) => type === 'VIDEO') && graph.isDescendant(layer.id, pageId))
      found.push(layer)
  return found
}

/** Layers by name; those sharing one are numbered in order, so a list tells them apart. */
export function namedOptions(layers: readonly SceneNode[]): TargetOption[] {
  const sharing = new Map<string, number>()
  for (const { name } of layers) sharing.set(name, (sharing.get(name) ?? 0) + 1)
  const numbered = new Map<string, number>()
  return layers.map(({ id, name }) => {
    if (sharing.get(name) === 1) return { value: id, label: name }
    const number = (numbered.get(name) ?? 0) + 1
    numbered.set(name, number)
    return { value: id, label: `${name} (${number})` }
  })
}
