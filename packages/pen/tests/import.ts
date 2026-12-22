import type { SceneGraph } from '@kalka/scene-graph'

import { parsePenFile, type PenDocument, type PenNode } from '../src'

/** Reads a document of these nodes, written as text first as a file has it. */
export function importNodes(children: PenNode[], rest?: Partial<PenDocument>): SceneGraph {
  return parsePenFile(JSON.stringify({ version: '2.17', ...rest, children }))
}

/** Reads a document of one node, and gives the layer it became. */
export function importNode(node: Omit<PenNode, 'id'>, rest?: Partial<PenDocument>) {
  return layer(importNodes([{ ...node, id: 'node' } as PenNode], rest), 'node')
}

export function layer(graph: SceneGraph, id: string) {
  const found = graph.getNode(id)
  if (!found) throw new Error(`No layer ${id}`)
  return found
}
