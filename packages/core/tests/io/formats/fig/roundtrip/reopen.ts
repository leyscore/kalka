import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { parseFigBuffer } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** The document as it is after being saved and opened again. */
export async function reopen(graph: SceneGraph): Promise<SceneGraph> {
  return parseFigFile((await exportFigFile(graph)).slice().buffer, { populate: 'all' })
}

/** The records of the file the document is saved to. */
export async function savedRecords(graph: SceneGraph): Promise<NodeChange[]> {
  return parseFigBuffer((await exportFigFile(graph)).slice().buffer).nodeChanges
}

/** The one layer that has this name, and this type when others share the name. */
export function named(graph: SceneGraph, name: string, type?: SceneNode['type']): SceneNode {
  const found = [...graph.getAllNodes()].filter(
    (node) => node.name === name && (!type || node.type === type)
  )
  if (found.length !== 1) throw new Error(`${found.length} layers named "${name}"`)
  return found[0]
}
