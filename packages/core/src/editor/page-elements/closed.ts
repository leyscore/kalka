import {
  keepsWrittenHTML,
  openedElements,
  setOpenedElements,
  type OpenedElements,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import { layerElement, type LayerElement } from './tree'

/** A `<dialog>`, a `<details>` or a popover, which shows what it holds once it is open. */
export interface PageDisclosure extends LayerElement {
  kind: 'dialog' | 'details' | 'popover'
  /** Its layer. */
  owner: SceneNode
  /** Whether its page starts with it open, which no code does with a popover. */
  isOpen: boolean
}

/** The `<dialog>`, `<details>` or popover a layer is; null for any other layer. */
export function disclosureOf(graph: SceneGraph, id: string): PageDisclosure | null {
  const place = layerElement(graph, id)
  const owner = graph.getNode(id)
  if (!place || !owner) return null
  const { attributes = {} } = place.source.element(place.element) ?? {}
  if (place.tag === 'dialog' || place.tag === 'details')
    return { ...place, kind: place.tag, owner, isOpen: 'open' in attributes }
  return 'popover' in attributes ? { ...place, kind: 'popover', owner, isOpen: false } : null
}

/** The layers that go out of sight when a dialog or a `<details>` closes. */
export function disclosedLayers(graph: SceneGraph, { owner, kind }: PageDisclosure): SceneNode[] {
  if (kind !== 'details') return [owner]
  const children = graph.getChildren(owner.id)
  const label = children.find((child) => layerElement(graph, child.id)?.tag === 'summary')
  return children.filter((child) => child !== label)
}

/** What shows and hides a layer: the dialog or popover it is, or the `<details>` it is straight in. */
export function disclosureShowing(graph: SceneGraph, node: SceneNode): PageDisclosure | null {
  if (!keepsWrittenHTML()) return null
  const own = disclosureOf(graph, node.id)
  if (own && own.kind !== 'details') return own
  const around = node.parentId ? disclosureOf(graph, node.parentId) : null
  if (around?.kind !== 'details') return null
  return disclosedLayers(graph, around).includes(node) ? around : null
}

/** What has to be open on the canvas for these layers to be seen there. */
function openedFor(graph: SceneGraph, ids: Iterable<string>): OpenedElements {
  const owners = new Set<string>()
  const layers = new Set<string>()
  for (const id of ids)
    for (let node = graph.getNode(id); node;) {
      const disclosure = node.visible ? null : disclosureShowing(graph, node)
      if (disclosure && !disclosure.isOpen && !owners.has(disclosure.owner.id)) {
        owners.add(disclosure.owner.id)
        for (const layer of disclosedLayers(graph, disclosure)) layers.add(layer.id)
      }
      node = node.parentId ? graph.getNode(node.parentId) : undefined
    }
  return { owners, layers }
}

/** Opens on the canvas the closed dialogs and answers that hold the selection, and no others. */
export function followSelectionOpen(ctx: EditorContext): void {
  const follow = () => {
    const { graph, state } = ctx
    if (!keepsWrittenHTML()) return
    const next = openedFor(graph, state.selectedIds)
    if (next.owners.size === 0 && openedElements(graph).owners.size === 0) return
    setOpenedElements(graph, next)
    ctx.requestRender()
  }
  ctx.onEditorEvent('selection:changed', follow)
  ctx.onEditorEvent('graph:replaced', follow)
  ctx.onEditorEvent('node:updated', (_id, changes) => {
    if ('written' in changes || 'visible' in changes) follow()
  })
}
