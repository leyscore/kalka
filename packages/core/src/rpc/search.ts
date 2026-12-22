import type { SceneNode } from '@kalka/scene-graph'

import { nodeSummary } from '#core/tools/layers'
import { queryByXPath, type XPathQueryOptions } from '#core/xpath'

import type { RPCCommand, RPCFailure } from './command'
import { boxOf, layersInside, sizeOf, type PlacedLayer, type SizedLayer } from './layers'

export interface FindArgs {
  /** How many layers to return; 100 when not said. */
  limit?: number
  /** Name of the page to search; every page when left out. */
  page?: string
  type?: string
  /** Part of the layer's name, in any case. */
  name?: string
}

export type FindNodeResult = SizedLayer

function matcher({ name, type }: FindArgs): (layer: SceneNode) => boolean {
  const part = (name ?? '').toLowerCase()
  const wanted = type?.toUpperCase()
  return (layer) => (!wanted || layer.type === wanted) && layer.name.toLowerCase().includes(part)
}

export const findCommand: RPCCommand<FindArgs, FindNodeResult[]> = {
  name: 'find',
  execute(graph, args) {
    const { page: wanted, limit = 100 } = args
    const matches = matcher(args)
    const found: FindNodeResult[] = []
    const page = wanted ? graph.getPages().find(({ name }) => name === wanted) : undefined
    if (wanted && !page) return found
    for (const { id } of page ? [page] : graph.getPages()) {
      for (const layer of layersInside(graph, id)) {
        if (found.length >= limit) return found
        if (matches(layer)) found.push({ ...nodeSummary(layer), ...sizeOf(layer) })
      }
    }
    return found
  }
}

export interface QueryArgs extends Pick<XPathQueryOptions, 'page' | 'limit'> {
  /** An XPath expression. */
  selector: string
}

export type QueryNodeResult = PlacedLayer

export const queryCommand: RPCCommand<QueryArgs, QueryNodeResult[] | RPCFailure> = {
  name: 'query',
  async execute(graph, { selector, page, limit }) {
    try {
      const layers = await queryByXPath(graph, selector, { page, limit })
      return layers.map((layer) => ({ ...nodeSummary(layer), ...boxOf(layer) }))
    } catch (thrown) {
      return { error: `XPath error: ${thrown instanceof Error ? thrown.message : String(thrown)}` }
    }
  }
}
