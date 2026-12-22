import { computeOverlaps } from '@kalka/core/tools/analyze/overlaps'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Box = [x: number, y: number, width: number, height: number]
type Options = Parameters<typeof computeOverlaps>[1]

/** Two boxes of 100 by 100, the second half across the first. */
export const CROSSED: Record<'first' | 'second', Box> = {
  first: [0, 0, 100, 100],
  second: [50, 50, 100, 100]
}

/** Layers named by the test, and what overlaps among them told by those names. */
export class OverlapScene {
  readonly graph = new SceneGraph()
  readonly page = this.graph.getPages()[0].id

  add(
    type: 'RECTANGLE' | 'FRAME' | 'TEXT' | 'VECTOR',
    name: string,
    [x, y, width, height]: Box,
    { inside = this.page, ...changes }: Partial<SceneNode> & { inside?: string } = {}
  ): string {
    const text = type === 'TEXT' ? { text: name, fontSize: 14 } : {}
    const box = { x, y, width, height }
    return this.graph.createNode(type, inside, { name, ...box, ...text, ...changes }).id
  }

  rect(name: string, box: Box, options?: Parameters<OverlapScene['add']>[3]): string {
    return this.add('RECTANGLE', name, box, options)
  }

  /** Adds two crossed rectangles, named after `prefix`. */
  cross(prefix = '', options?: Parameters<OverlapScene['add']>[3]): void {
    this.rect(`${prefix}1`, CROSSED.first, options)
    this.rect(`${prefix}2`, CROSSED.second, options)
  }

  report(options?: Options) {
    return computeOverlaps(this.graph, options)
  }

  /** Every finding as "category: name, name", the names and the findings in alphabetical order. */
  found(options?: Options): string[] {
    return this.report(options)
      .overlaps.map(
        ({ category, nodeA, nodeB }) =>
          `${category}: ${[nodeA.name, nodeB.name].toSorted((a, b) => a.localeCompare(b)).join(', ')}`
      )
      .toSorted((a, b) => a.localeCompare(b))
  }
}
