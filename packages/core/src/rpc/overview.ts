import { sumBy } from 'es-toolkit/math'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { DocumentFontStatus } from '#core/text/font/status'
import { prepareGraphFonts } from '#core/text/prepare'
import { nodeSummary, type LayerSummary } from '#core/tools/layers'

import type { RPCCommand, RPCFailure } from './command'
import { boxOf, layersInside, type PlacedLayer } from './layers'

/** The document in numbers: layers in all, of each type and on each page, and the fonts they use. */
function census(graph: SceneGraph) {
  const pages = graph.getPages().map(({ id, name }) => ({
    name,
    layers: [...layersInside(graph, id)]
  }))
  const types: Record<string, number> = {}
  const families = new Set<string>()
  for (const { type, fontFamily } of pages.flatMap(({ layers }) => layers)) {
    types[type] = (types[type] ?? 0) + 1
    families.add(fontFamily)
  }
  families.delete('')
  return {
    pages: pages.length,
    totalNodes: sumBy(pages, ({ layers }) => layers.length),
    types,
    fonts: [...families].sort(),
    pageCounts: Object.fromEntries(pages.map(({ name, layers }) => [name, layers.length]))
  }
}

export type InfoResult = ReturnType<typeof census>

export const infoCommand: RPCCommand<void, InfoResult> = { name: 'info', execute: census }

/** Loads the fonts of every page, so that the answer covers those not opened yet. */
export const fontStatusCommand: RPCCommand<void, DocumentFontStatus> = {
  name: 'font-status',
  async execute(graph) {
    const pages = graph.getPages().map(({ id }) => id)
    return prepareGraphFonts(graph, pages.length === 0 ? [graph.rootId] : pages)
  }
}

export interface PageItem extends Pick<LayerSummary, 'id' | 'name'> {
  /** How many layers the page holds. */
  nodes: number
}

export const pagesCommand: RPCCommand<void, PageItem[]> = {
  name: 'pages',
  execute: (graph) =>
    graph
      .getPages()
      .map(({ id, name }) => ({ id, name, nodes: [...layersInside(graph, id)].length }))
}

export interface TreeArgs {
  /** The page's name; the first page when left out. */
  page?: string
  /** How many levels to show below the page's own layers; all of them when left out. */
  depth?: number
}

export interface TreeNodeResult extends PlacedLayer {
  children?: TreeNodeResult[]
}

export interface TreeResult {
  page: LayerSummary
  /** The layers that sit directly on the page. */
  children: TreeNodeResult[]
}

function branches(graph: SceneGraph, parent: SceneNode, levels: number): TreeNodeResult[] {
  return graph.getChildren(parent.id).map((layer) => ({
    ...nodeSummary(layer),
    ...boxOf(layer),
    ...(levels > 0 && layer.childIds.length > 0 && { children: branches(graph, layer, levels - 1) })
  }))
}

export const treeCommand: RPCCommand<TreeArgs, TreeResult | RPCFailure> = {
  name: 'tree',
  execute(graph, { page: wanted, depth = Infinity }) {
    const pages = graph.getPages()
    const page = wanted ? pages.find(({ name }) => name === wanted) : pages.at(0)
    if (page) return { page: nodeSummary(page), children: branches(graph, page, depth) }
    const names = pages.map(({ name }) => name).join(', ')
    return { error: `Page "${wanted}" not found. Available: ${names}` }
  }
}
