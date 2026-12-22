import { recordInstanceOverride, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import type { FigmaAPI, FigmaNodeProxy } from '#core/figma-api'

/** How tools report a failure the caller can act on, instead of throwing. */
export interface ToolFailure {
  error: string
}

export interface LayerSummary {
  id: string
  name: string
  type: string
}

export const messageOf = (thrown: unknown): string =>
  thrown instanceof Error ? thrown.message : String(thrown)

export const failureOf = (thrown: unknown): ToolFailure => ({ error: messageOf(thrown) })

/** What `run` returns, or the failure it threw. */
export function reporting<Result>(run: () => Result): Result | ToolFailure {
  try {
    return run()
  } catch (thrown) {
    return failureOf(thrown)
  }
}

/** `reporting` for work that ends later. */
export async function reportingAsync<Result>(
  run: () => Promise<Result>
): Promise<Result | ToolFailure> {
  try {
    return await run()
  } catch (thrown) {
    return failureOf(thrown)
  }
}

export const notFound = (id: string, what = 'Node'): ToolFailure => ({
  error: `${what} "${id}" not found`
})

/** Which layers a call named, or null as soon as one of them does not exist. */
export function layersNamed(figma: FigmaAPI, ids: readonly string[]): FigmaNodeProxy[] | null {
  const layers = existingLayers(figma, ids)
  return layers.length === ids.length ? layers : null
}

/** The layers among `ids` that exist, in the order given. */
export function existingLayers(figma: FigmaAPI, ids: readonly string[]): FigmaNodeProxy[] {
  return ids.flatMap((id) => figma.getNodeById(id) ?? [])
}

/** Runs `use` on the stored layer behind `id`, or reports that there is none. */
export function withStoredLayer<Result>(
  figma: FigmaAPI,
  id: string,
  use: (layer: SceneNode) => Result
): Result | ToolFailure {
  const layer = figma.graph.getNode(id)
  return layer ? use(layer) : notFound(id)
}

/** Every layer of the current page, a parent before its children. */
export function pageLayers({ graph, currentPageId }: FigmaAPI): SceneNode[] {
  return graph.flattenTree(currentPageId).map(({ node }) => node)
}

export class NodeNotFoundError extends Error {
  override readonly name = 'NodeNotFoundError'

  constructor(id: string) {
    super(`Node not found: ${id}`)
  }
}

/** The layer behind `id`, for callers that would rather catch than check. */
export function requireNode(figma: FigmaAPI, id: string): FigmaNodeProxy {
  const layer = figma.getNodeById(id)
  if (layer) return layer
  throw new NodeNotFoundError(id)
}

/** Every property a layer exposes, with children down to `depth` levels (all when omitted). */
export function nodeToResult(layer: FigmaNodeProxy, depth?: number): Record<string, unknown> {
  return layer.toJSON(depth)
}

/** Enough to name a layer in a result and to find it again. */
export function nodeSummary({ id, name, type }: LayerSummary): LayerSummary {
  return { id, name, type }
}

/**
 * Writes fields of a layer. The instance it is in, if any, notes them as its own changes: the
 * layer would else go back to what the component has.
 */
export function writeLayer(graph: SceneGraph, id: string, changes: Partial<SceneNode>): void {
  graph.updateNode(id, changes)
  recordInstanceOverride(graph, id, Object.keys(changes))
}
