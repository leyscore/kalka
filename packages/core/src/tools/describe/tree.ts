import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { notFound } from '#core/tools/layers'

import { detectIssues } from './issues'
import { detectRole } from './roles'
import type { DescribeIssue } from './subject'
import { describeLayout, describeVisual, summarize } from './summaries'

interface ChildDescription extends Pick<SceneNode, 'id' | 'name'> {
  /** What it seems to be for: a button, a card, a heading. */
  role: string
  summary: string
  children?: ChildDescription[]
  issues?: DescribeIssue[]
}

const DEEPEST = 5

/** How deep to go when nobody says: the fewer layers there are, the more of each is worth saying. */
const DEPTH_BY_SIZE = [
  { layers: 15, depth: 4 },
  { layers: 40, depth: 3 },
  { layers: 100, depth: 2 }
]

function autoDepth(graph: SceneGraph, id: string): number {
  const size = graph.flattenTree(id).length
  return DEPTH_BY_SIZE.find(({ layers }) => size <= layers)?.depth ?? 1
}

/** Descriptions of one part of the document; empty lists are left out of what the agent reads. */
class Describer {
  constructor(
    private readonly graph: SceneGraph,
    private readonly grid: number
  ) {}

  layer(layer: SceneNode, depth: number) {
    const { id, name, type, width, height } = layer
    const layout = describeLayout(layer)
    return {
      id,
      name,
      type,
      role: detectRole(layer),
      size: `${width}×${height}`,
      visual: describeVisual(layer, this.graph),
      ...(layout && { layout }),
      ...this.children(layer, depth),
      ...this.issues(layer)
    }
  }

  private child(layer: SceneNode, depth: number): ChildDescription {
    return {
      role: detectRole(layer),
      name: layer.name,
      summary: summarize(layer, this.graph),
      id: layer.id,
      ...this.issues(layer),
      ...(depth > 0 && this.children(layer, depth))
    }
  }

  private children(layer: SceneNode, depth: number): Pick<ChildDescription, 'children'> {
    const children = this.graph
      .getChildren(layer.id)
      .filter(({ visible }) => visible)
      .map((child) => this.child(child, depth - 1))
    return children.length > 0 ? { children } : {}
  }

  private issues(layer: SceneNode): Pick<ChildDescription, 'issues'> {
    const issues = detectIssues(layer, this.grid, this.graph)
    return issues.length > 0 ? { issues } : {}
  }
}

export interface DescribeOptions {
  /** Levels of children to describe; it depends on how many there are when left out. */
  depth?: number
  grid: number
}

/** What a layer is, how it looks, what it holds, and what seems wrong with it. */
export function describeLayer(graph: SceneGraph, id: string, { depth, grid }: DescribeOptions) {
  const layer = graph.getNode(id)
  if (!layer) return { id, ...notFound(id) }
  const levels = Math.min(depth ?? autoDepth(graph, id), DEEPEST)
  return new Describer(graph, grid).layer(layer, levels)
}
