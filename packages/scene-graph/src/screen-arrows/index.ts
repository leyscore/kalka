import type { SceneGraph } from '../index'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { KALKA_PLUGIN_DATA } from '../plugin-data/fields'
import { randomHex } from '../random'
import type { SceneNode } from '../types'
import { MAX_ARROW_LABEL, type ScreenArrow } from './schema'

export { MAX_ARROW_LABEL, type ScreenArrow } from './schema'

/** What an arrow is made of, before it has an id. */
export type NewScreenArrow = Omit<ScreenArrow, 'id'>

/**
 * The screens that arrows can link on a page, by id: its own layers, and those of its sections,
 * which only gather screens.
 */
export function linkableScreens(graph: SceneGraph, pageId: string): Map<string, SceneNode> {
  const screens = new Map<string, SceneNode>()
  const visit = (parentId: string) => {
    for (const layer of graph.getChildren(parentId))
      if (layer.type === 'SECTION') visit(layer.id)
      else screens.set(layer.id, layer)
  }
  visit(pageId)
  return screens
}

/** The screen a layer is in, itself included; none for a section or a page. */
export function linkableScreenOf(graph: SceneGraph, nodeId: string): SceneNode | undefined {
  return graph.closest(nodeId, (layer) => {
    const parent = layer.parentId ? graph.getNode(layer.parentId) : undefined
    return layer.type !== 'SECTION' && (parent?.type === 'CANVAS' || parent?.type === 'SECTION')
  })
}

function storedArrows(graph: SceneGraph, pageId: string): ScreenArrow[] {
  const page = graph.getNode(pageId)
  return readPluginData(page?.pluginData, KALKA_PLUGIN_DATA.screenArrows) ?? []
}

/**
 * The arrows of a page whose two screens are on it. One whose screen was deleted or moved to
 * another page is kept, unseen, until the next change, so that undoing the deletion shows it again.
 */
export function screenArrows(graph: SceneGraph, pageId: string): ScreenArrow[] {
  const arrows = storedArrows(graph, pageId)
  if (arrows.length === 0) return arrows
  const screens = linkableScreens(graph, pageId)
  return arrows.filter(({ from, to }) => from !== to && screens.has(from) && screens.has(to))
}

/** What to change on a page for it to have these arrows and no other. */
export function screenArrowChanges(
  graph: SceneGraph,
  pageId: string,
  arrows: readonly ScreenArrow[]
): Pick<SceneNode, 'pluginData'> {
  const entries = graph.getNode(pageId)?.pluginData ?? []
  const stored = arrows.length > 0 ? [...arrows] : undefined
  return { pluginData: withPluginData(entries, KALKA_PLUGIN_DATA.screenArrows, stored) }
}

/** A label as it is stored: on one line and not too long, or none for an empty one. */
export function arrowLabel(text: string | undefined): string | undefined {
  return text?.replaceAll(/\s+/g, ' ').trim().slice(0, MAX_ARROW_LABEL).trim() || undefined
}

/** An arrow without an empty label. */
export function screenArrow({ id, from, to, label }: ScreenArrow): ScreenArrow {
  const text = arrowLabel(label)
  return text ? { id, from, to, label: text } : { id, from, to }
}

/**
 * These arrows and one more. Two screens have one arrow each way, so linking them again gives the
 * arrow there is its new label, if one is given.
 */
export function linkedWith(arrows: readonly ScreenArrow[], added: NewScreenArrow): ScreenArrow[] {
  const known = arrows.find(({ from, to }) => from === added.from && to === added.to)
  if (!known) return [...arrows, screenArrow({ ...added, id: randomHex(6) })]
  const label = arrowLabel(added.label) ?? known.label
  return arrows.map((arrow) => (arrow === known ? screenArrow({ ...known, label }) : arrow))
}

/** Gives a page's copy the arrows of the page, between the copies of its screens. */
export function copyScreenArrows(graph: SceneGraph, pageId: string, copyId: string): void {
  const arrows = screenArrows(graph, pageId)
  if (arrows.length === 0) return
  // A copy has its layers in the same order.
  const copies = [...linkableScreens(graph, copyId).keys()]
  const copyOf = new Map(
    [...linkableScreens(graph, pageId).keys()].map((id, index) => [id, copies.at(index) ?? ''])
  )
  const copied = arrows.map(({ from, to, label }) =>
    screenArrow({
      id: randomHex(6),
      from: copyOf.get(from) ?? '',
      to: copyOf.get(to) ?? '',
      label
    })
  )
  graph.updateNode(copyId, screenArrowChanges(graph, copyId, copied))
}
