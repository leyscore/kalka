import { omit } from 'es-toolkit'
import { cloneVNode, h, type VNode } from 'vue'

import {
  BUTTON_RESET,
  type ControlRole,
  type DesignElement,
  type DesignNode
} from '@kalka/dom-css/export'
import { layerPath, type SceneGraph } from '@kalka/scene-graph'

import { liveLayer, type ElementChanges } from '#vue/canvas/islands/parts'
import type { IslandState } from '#vue/canvas/islands/state'

interface IslandView {
  /** A graph in which the instances already show the state they are in. */
  graph: SceneGraph
  /** The island's own layer, which paths start from. */
  rootId: string
  /** How each control runs now. */
  state: IslandState
  /** What each layer is to a control, by its path. */
  roles: ReadonlyMap<string, ControlRole>
  /** What a layer plays behind its own content, such as a presented video paint's clip. */
  media?: (nodeId: string) => VNode | null
}

type Style = Record<string, string | undefined>

/** The design's style with a control's; what its component sets itself is absent, not empty. */
function styleOf({ inlineStyle }: DesignElement, changes: ElementChanges): Style {
  const reset = changes.tag === 'button' ? BUTTON_RESET : undefined
  const drawn: Style = { ...reset, ...inlineStyle, ...changes.style }
  return omit(drawn, changes.omit ?? [])
}

/** Combines a layer's designed element with the changes of the live control it plays a role in. */
function drawLayer(
  view: IslandView,
  element: DesignElement,
  path: string,
  changes: ElementChanges = {}
): VNode {
  const style = styleOf(element, changes)
  const layer = element.sourceSceneNodeId
  const { 'data-kalka-node-id': _id, ...attrs } = element.attrs
  const media = layer ? view.media?.(layer) : null
  if (media) {
    // Media plays behind the layer's content, in a stacking context of its own.
    style.isolation = 'isolate'
    style.position ??= 'relative'
    // A layer drawn as its picture alone holds the media instead, the picture as its poster.
    if (element.tagName === 'img' && !changes.tag) {
      const clip = cloneVNode(media, { poster: attrs.src })
      return h('div', { key: path, 'data-layer': path, style }, [clip])
    }
  }
  const content: Array<VNode | string> = media ? [media] : []
  if (!changes.empty)
    for (const child of element.children) content.push(renderNode(view, child, path))
  const props = { ...attrs, key: path, 'data-layer': path, style, ...changes.props }
  return h(changes.tag ?? element.tagName, props, content)
}

/** Renders a layer and what it holds, as designed or as part of a control that works. */
export function renderNode(view: IslandView, node: DesignNode, parentPath: string): VNode | string {
  if (node.type === 'text') return node.text
  const layer = node.sourceSceneNodeId
  const path = layer ? layerPath(view.graph, view.rootId, layer) : parentPath
  const role = view.roles.get(path)
  if (!role) return drawLayer(view, node, path)
  const { parts = [], ...changes } = liveLayer(role, view)
  let draw = () => drawLayer(view, node, path, changes)
  for (const { component, props } of parts.toReversed()) {
    const inside = draw
    draw = () => h(component, { asChild: true, ...props }, { default: inside })
  }
  return draw()
}
