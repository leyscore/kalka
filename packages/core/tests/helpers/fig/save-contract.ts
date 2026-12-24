import { expect } from 'bun:test'

import { omit, partition } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** A copy of every layer, to compare with what the document holds once it is saved. */
export const snapshotNodes = (graph: SceneGraph): Map<string, SceneNode> =>
  new Map(structuredClone([...graph.nodeEntries()]))

/** Tells the layers of the pages that only the file knows, those pages included. */
function internalLayers(graph: SceneGraph) {
  const hidden = new Set(graph.getPages(true).flatMap((page) => (page.internalOnly ? page.id : [])))
  const isInternal = ({ id, parentId }: SceneNode): boolean => {
    if (hidden.has(id)) return true
    const parent = parentId ? graph.getNode(parentId) : undefined
    return parent !== undefined && isInternal(parent)
  }
  return isInternal
}

/**
 * To write a whole file, a save may load what its internal pages lack, such as the variants of a
 * component set that no visible page uses. Nothing else in the document may change by it.
 */
export function expectSaveLoadedOnlyInternalPages(
  graph: SceneGraph,
  before: ReadonlyMap<string, SceneNode>
): void {
  const isInternal = internalLayers(graph)
  const [internal, visible] = partition([...before.values()], isInternal)
  for (const layer of visible) expect(graph.getNode(layer.id)).toEqual(layer)

  for (const layer of internal) {
    const saved = graph.getNode(layer.id)
    if (!saved) throw new Error(`The save removed ${layer.name}`)
    expect(omit(saved, ['childIds'])).toEqual(omit(layer, ['childIds']))
    // What was loaded may come between the layers it had, which stay in order.
    expect(saved.childIds.filter((id) => before.has(id))).toEqual(layer.childIds)
  }

  const added = [...graph.getAllNodes()].filter(({ id }) => !before.has(id))
  expect(added.filter((layer) => !isInternal(layer))).toEqual([])
}
