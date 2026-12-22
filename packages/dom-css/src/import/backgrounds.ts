import { partition } from 'es-toolkit/array'
import { pick } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { mergedStyle, pickStyle } from '@kalka/scene-graph/css-model'

import type { DesignNode, LayoutBox } from '../types'

/** CSS a layer keeps as written that paints its background or gives it its shape. */
const isBackground = ([property]: [string, string]) =>
  /^(?:background|border-radius|border-(?:top|bottom)-(?:left|right)-radius)/.test(property)

/** How a page stacks a box: only a positioned one leaves its place in the flow of paint. */
function stacking(node: DesignNode): { positioned: boolean; zIndex: number } {
  if (node.type === 'text') return { positioned: false, zIndex: Number.NaN }
  const style = mergedStyle(node)
  const positioned = (pickStyle(style, 'position') ?? 'static') !== 'static'
  return { positioned, zIndex: Number.parseInt(pickStyle(style, 'z-index') ?? '', 10) }
}

const meet = (from: number, size: number, otherFrom: number, otherSize: number) =>
  from < otherFrom + otherSize && otherFrom < from + size

const overlap = (a: LayoutBox, b: LayoutBox) =>
  meet(a.x, a.width, b.x, b.width) && meet(a.y, a.height, b.y, b.height)

/**
 * Gives the background of some boxes a layer of its own, further down among its siblings.
 *
 * On a page, all backgrounds in the flow are painted before any positioned box, wherever they are
 * written; only their content comes after. When a sheet is pulled up over a hero by a negative
 * margin, the hero's positioned picture shows over the sheet's background and under its text. A
 * layer has a single depth, so here the sheet is split in two around the picture.
 */
export function lowerBackgrounds(
  graph: SceneGraph,
  parent: Readonly<SceneNode>,
  placed: ReadonlyArray<readonly [DesignNode, Readonly<SceneNode>]>
): void {
  /** The boxes seen so far that a page paints over the backgrounds of the flow. */
  const raised: Array<{ box: LayoutBox; id: string }> = []
  for (const [node, layer] of placed) {
    const box = node.layoutBox
    if (node.type === 'text' || !box) continue
    const { positioned, zIndex } = stacking(node)
    if (positioned) {
      if (!(zIndex < 0)) raised.push({ box, id: layer.id })
      continue
    }
    const over = raised.find((other) => overlap(other.box, box))
    const [background, rest] = partition(Object.entries(layer.style), isBackground)
    const paints = layer.fills.length > 0 || background.length > 0
    if (!over || layer.type !== 'FRAME' || !paints) continue

    const backdrop = graph.createNode('FRAME', parent.id, {
      ...pick(layer, ['x', 'y', 'width', 'height', 'fills', 'cornerRadius', 'independentCorners']),
      ...pick(layer, ['topLeftRadius', 'topRightRadius', 'bottomRightRadius', 'bottomLeftRadius']),
      name: `${layer.name} background`,
      style: Object.fromEntries(background)
    })
    graph.reorderChild(backdrop.id, parent.id, parent.childIds.indexOf(over.id))
    graph.setNodeFieldsRaw(layer.id, { fills: [], style: Object.fromEntries(rest) })
  }
}
