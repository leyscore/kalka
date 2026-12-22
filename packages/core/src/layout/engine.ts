import type { MeasuredGeometry } from '@kalka/dom-css/export'
import { keepsWrittenHTML, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { borderInset, laysOutChildren } from '@kalka/scene-graph/css-model'

/**
 * Below this, a measured value is the value the layer already has. A browser places boxes on
 * 1/64 of a pixel, rounding down: were that step written back, the next layout would round down
 * again, and a turned layer would slide a little on every frame drawn. Twice the step leaves
 * room for the precision a box loses far from its artboard's corner.
 */
const EPSILON = 1 / 32

/**
 * Lays out layers in a browser, which renders them as DOM: it lays out a layer's subtree and
 * writes the resulting geometry back into the graph. Core computes no layout itself.
 */
export interface LayoutEngine {
  /**
   * Lays out `nodeId` and everything inside it, writing `x`, `y`, `width` and `height`.
   * Returns false when it did not, for graphs or pages the engine does not draw: the engine
   * installed before it gets the layer, and without one the layers keep the geometry they have.
   */
  layout(graph: SceneGraph, nodeId: string): boolean
  /**
   * The CSS the browser computed for a layer as it draws it, for the properties named (all of
   * them when the list is empty). Null when the engine does not draw the layer right now.
   */
  computedStyle?(
    graph: SceneGraph,
    nodeId: string,
    properties: readonly string[]
  ): Record<string, string> | null
  /**
   * Makes the engine draw a layer where {@link computedStyle} can read it, as a canvas wakes an
   * artboard it holds asleep. Resolves with whether it does now.
   */
  drawLayer?(graph: SceneGraph, nodeId: string): Promise<boolean>
  /**
   * Whether the engine lays out the page of `graph` it shows next as it shows it, as a canvas on
   * screen drawing the graph does, so laying the page out before is wasted.
   */
  presentsPages?(graph: SceneGraph): boolean
}

/** Installed engines, the latest last: uninstalling one gives layout back to the one before. */
const installed: LayoutEngine[] = []

/** Routes layout through `engine` until the returned function uninstalls it. */
export function installLayoutEngine(engine: LayoutEngine): () => void {
  installed.push(engine)
  return () => {
    const index = installed.lastIndexOf(engine)
    if (index !== -1) installed.splice(index, 1)
  }
}

export function getLayoutEngine(): LayoutEngine | null {
  return installed.at(-1) ?? null
}

/**
 * Lays out `nodeId` with the latest engine that draws it: one that leaves it gives it to the one
 * installed before, such as the canvas to an off-screen page. False when none laid it out.
 */
export function layOutWithEngines(graph: SceneGraph, nodeId: string): boolean {
  for (let index = installed.length - 1; index >= 0; index--) {
    if (installed[index].layout(graph, nodeId)) return true
  }
  return false
}

/** Whether an installed engine lays out the page of `graph` it shows next, as it shows it. */
export function presentsPages(graph: SceneGraph): boolean {
  return installed.some((engine) => engine.presentsPages?.(graph) ?? false)
}

/** The computed CSS of a layer from the latest engine that draws it, or null when none does. */
export function computedStyleWithEngines(
  graph: SceneGraph,
  nodeId: string,
  properties: readonly string[]
): Record<string, string> | null {
  for (let index = installed.length - 1; index >= 0; index--) {
    const styles = installed[index].computedStyle?.(graph, nodeId, properties)
    if (styles) return styles
  }
  return null
}

/** Asks the latest engine that can draw a layer to draw it, so its computed CSS can be read. */
export async function drawLayerWithEngines(graph: SceneGraph, nodeId: string): Promise<boolean> {
  for (let index = installed.length - 1; index >= 0; index--) {
    if (await installed[index].drawLayer?.(graph, nodeId)) return true
  }
  return false
}

/**
 * A measured place as the layer has to say it. A freely placed layer writes its place back as an
 * inset from inside the border the model gives its parent. Where the browser draws another one,
 * thinner on this screen or set by CSS the model doesn't read, that has to be the inset it was
 * measured at: the layer would move by the difference at every layout.
 */
function writtenBack(
  graph: SceneGraph,
  node: SceneNode,
  geometry: MeasuredGeometry
): MeasuredGeometry {
  const { border, x, y } = geometry
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (!parent || (laysOutChildren(parent) && node.layoutPositioning !== 'ABSOLUTE')) return geometry
  if (keepsWrittenHTML() && node.writtenElement !== null) return geometry
  return {
    ...geometry,
    ...(x !== undefined && { x: x - (border?.left ?? 0) + borderInset(parent, 'left') }),
    ...(y !== undefined && { y: y - (border?.top ?? 0) + borderInset(parent, 'top') })
  }
}

/**
 * Writes the boxes a browser laid out back into the layers' `x`, `y`, `width` and `height`, as
 * layout's own result: they become a cache of what the browser computed, not an edit.
 */
export function applyMeasuredLayout(
  graph: SceneGraph,
  measured: ReadonlyMap<string, MeasuredGeometry>
): void {
  if (measured.size === 0) return
  graph.withLayoutMutations(() => {
    for (const [id, box] of measured) {
      const node = graph.getNode(id)
      if (!node) continue
      const geometry = writtenBack(graph, node, box)
      const changes: Partial<Pick<SceneNode, 'x' | 'y' | 'width' | 'height'>> = {}
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        const value = geometry[key]
        if (value !== undefined && Math.abs(value - node[key]) > EPSILON) changes[key] = value
      }
      if (Object.keys(changes).length > 0) graph.updateNode(id, changes)
    }
  })
}
