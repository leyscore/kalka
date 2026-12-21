import {
  sceneNodeToDesignDocument,
  type SceneGraphToDesignOptions
} from '#dom-css/export/projection'
import type { DesignElement, DesignNode, DesignText } from '#dom-css/types'
import { omit } from 'es-toolkit/object'

import {
  behaviourOwner,
  instanceMainComponent,
  instanceSlotFrames,
  layerPath,
  partBinding,
  readBehaviour,
  readIcon,
  slotPropertyId,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/** One layer as one variant draws it. */
export interface VariantLayer {
  type: 'element'
  /** The same for a layer in every variant that draws it the same way (`layerKey`). */
  key: string
  kind: string | undefined
  name: string
  element: DesignElement
  children: Array<VariantLayer | DesignText>
}

/** Properties that place a variant among the others on the canvas, no part of its own look. */
export const PLACEMENT = ['position', 'inset', 'top', 'right', 'bottom', 'left']

/**
 * What is drawn in place of a plain layer: the component of an instance, whichever variant of it,
 * or an icon. Undefined for the plain ones.
 */
export function layerKind(graph: SceneGraph, node: SceneNode | undefined): string | undefined {
  if (node?.type === 'INSTANCE') {
    const main = instanceMainComponent(graph, node)
    return `instance ${(main && behaviourOwner(graph, main)?.id) ?? ''}`
  }
  const icon = node && readIcon(node)
  return icon ? `icon ${icon.name}` : undefined
}

/**
 * A key made of where a layer is, what it draws and the words in it. Including the last two makes
 * a layer with other words, or another icon, a layer of its own that comes and goes with its
 * variant, since no style could turn the one into the other.
 */
function layerKey(path: string, kind: string | undefined, element: DesignElement): string {
  const texts = element.children.flatMap((child) => (child.type === 'text' ? [child.text] : []))
  const parts = [path]
  if (kind) parts.push(kind)
  if (texts.length > 0) parts.push(texts.join(''))
  return parts.join('\0')
}

function readLayers(
  graph: SceneGraph,
  variantId: string,
  nodes: DesignNode[],
  parentKey: string
): VariantLayer['children'] {
  return nodes.map((element, index) => {
    if (element.type === 'text') return element
    const { sourceSceneNodeId: id, sourceSceneNode: source } = element
    const path = id ? layerPath(graph, variantId, id) : `${parentKey}/~${index}`
    const kind = layerKind(graph, source)
    const key = layerKey(path, kind, element)
    const children = readLayers(graph, variantId, element.children, key)
    return { type: 'element', key, kind, name: source?.name ?? element.tagName, element, children }
  })
}

/**
 * Layers to project even where a variant hides them, because the generated component is what
 * shows them: those a boolean property turns on and off, and, for tabs, every panel.
 */
function layersShownByCode(graph: SceneGraph, variant: SceneNode): Set<string> {
  const shown = new Set<string>()
  const owner = behaviourOwner(graph, variant)
  const behaviour = owner && readBehaviour(owner)
  if (behaviour?.kind === 'tabs') {
    const panels = partBinding(behaviour, 'panels')
    const frame = instanceSlotFrames(graph, variant).find((it) => slotPropertyId(it) === panels)
    if (panels && frame) for (const id of frame.childIds) shown.add(id)
  }
  const pending = [...graph.getChildren(variant.id)]
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (node.componentPropertyReferences.some(({ field }) => field === 'VISIBLE'))
      shown.add(node.id)
    // What is inside an instance answers to that component's own properties.
    if (node.type !== 'INSTANCE') pending.push(...graph.getChildren(node.id))
  }
  return shown
}

/** Projects a variant to DOM as if it stood alone, or null when it draws no element. */
export function projectVariant(
  graph: SceneGraph,
  variant: SceneNode,
  { vectorElement }: Pick<SceneGraphToDesignOptions, 'vectorElement'> = {}
): VariantLayer | null {
  const { children: roots } = sceneNodeToDesignDocument(graph, variant.id, {
    includeSourceIds: false,
    vectorElement,
    shown: layersShownByCode(graph, variant)
  })
  const element = roots.at(0)
  if (element?.type !== 'element') return null
  const drawn = element.inlineStyle ?? {}
  element.inlineStyle = omit(drawn, PLACEMENT)
  // Absolute layers inside are placed from this element, so it has to stay positioned.
  if (drawn.position) element.inlineStyle.position = 'relative'
  return {
    type: 'element',
    key: '',
    kind: undefined,
    name: variant.name,
    element,
    children: readLayers(graph, variant.id, element.children, '')
  }
}
