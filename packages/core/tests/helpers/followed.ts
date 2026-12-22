import { exportFigFile, parseFigFile } from '@kalka/core/io/formats/fig'
import type { SceneGraph } from '@kalka/scene-graph'

/** Waits for the instances of a changed component, and the other widths of a page, to follow. */
export const followed = () => Bun.sleep(0)

/** What a layer shows: its name, with those inside it. */
export function outline(graph: SceneGraph, id: string): string {
  const { name, childIds } = graph.getNode(id) ?? { name: '', childIds: [] }
  const inside = childIds.map((child) => outline(graph, child)).join(' ')
  return inside ? `${name}(${inside})` : name
}

/** What each page shows. */
export const outlines = (graph: SceneGraph) => graph.getPages().map(({ id }) => outline(graph, id))

/** The document as its `.fig` file has it. */
export async function reopened(graph: SceneGraph): Promise<SceneGraph> {
  const file = await exportFigFile(graph)
  return parseFigFile(file.slice().buffer, { populate: 'all' })
}
