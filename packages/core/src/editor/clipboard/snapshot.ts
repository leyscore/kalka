import {
  handoffThreadsOn,
  linkToMainComponents,
  STYLE_LINK_FIELDS,
  type CommentThread,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { outermost } from '#core/editor/structure/selection'

import { captureClipboardVariables, type ClipboardVariables } from './variables'

export type ClipboardNodeTree = SceneNode & { children?: ClipboardNodeTree[] }

/** What copied layers point at, for a document that does not have it. */
export interface ClipboardNeeds {
  components: ClipboardNodeTree[]
  styles: SceneNode[]
  variables: ClipboardVariables
  images: Map<string, Uint8Array>
}

export interface ClipboardSnapshot {
  /** The root of the document the layers are from, which has all they point at. */
  sourceRootId: string
  nodes: ClipboardNodeTree[]
  needs: ClipboardNeeds
  /** Written by Copy properties: Paste skips it and Paste properties reads it, as in Figma. */
  properties?: boolean
  /** The copied layers' annotations and measurements, which their pasted copies take. */
  handoff?: CommentThread[]
}

/** Copies layers with everything they need to be pasted, in this document or in another. */
export function captureClipboardSnapshot(
  graph: SceneGraph,
  selected: SceneNode[]
): ClipboardSnapshot {
  const copied: SceneNode[] = []
  const copy = (layer: SceneNode): ClipboardNodeTree => {
    copied.push(layer)
    return { ...structuredClone(layer), children: graph.getChildren(layer.id).map(copy) }
  }

  const nodes = outermost(selected).map(copy)
  for (const tree of nodes) linkToMainComponents(graph, tree)

  const chosen = new Set(selected.map(({ id }) => id))
  const components = new Map<string, ClipboardNodeTree>()
  /** Adds the components a tree's instances follow, and those the instances in these follow. */
  const addComponents = ({ componentId, children }: ClipboardNodeTree) => {
    const component = componentId ? graph.getNode(componentId) : undefined
    const isMain = component?.type === 'COMPONENT' || component?.type === 'COMPONENT_SET'
    if (isMain && !components.has(component.id) && !chosen.has(component.id)) {
      const tree = copy(component)
      components.set(component.id, tree)
      addComponents(tree)
    }
    children?.forEach(addComponents)
  }
  nodes.forEach(addComponents)

  const styleIds = new Set(copied.flatMap((layer) => STYLE_LINK_FIELDS.map((link) => layer[link])))
  const styles = Array.from(graph.nodesSetting('sharedStyleType')).filter(
    ({ source }) => source.id && styleIds.has(source.id)
  )
  const threads = handoffThreadsOn(
    graph,
    copied.map(({ id }) => id)
  )
  return {
    sourceRootId: graph.rootId,
    nodes,
    needs: {
      components: [...components.values()],
      styles: styles.map((style) => structuredClone(style)),
      variables: captureClipboardVariables(graph, copied),
      images: imagesOf(graph, copied)
    },
    handoff: structuredClone(threads)
  }
}

/** Copies of the images these layers are painted with. */
function imagesOf(graph: SceneGraph, layers: readonly SceneNode[]): Map<string, Uint8Array> {
  const images = new Map<string, Uint8Array>()
  for (const { imageHash } of layers.flatMap(({ fills, strokes }) => [...fills, ...strokes])) {
    const bytes = imageHash && !images.has(imageHash) ? graph.images.get(imageHash) : undefined
    if (imageHash && bytes) images.set(imageHash, bytes.slice())
  }
  return images
}
