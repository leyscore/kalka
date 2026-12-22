import type { FigSessionCheckpoint } from './materialize'

/**
 * The layer each record of the file became, by the record's GUID. An instance in a component is
 * one of them, and what it shows is not: those are layers without a record of their own.
 */
export function figCheckpointRecords({
  sources,
  components
}: FigSessionCheckpoint): Map<string, string> {
  const layers = new Map(sources)
  for (const [componentId, { rootId, nodes }] of components) {
    layers.set(componentId, rootId)
    /** The paths of the instances so far. A layer always comes after those it is in. */
    const instances = new Set<string>()
    for (const { path, nodeId, mainComponentId } of nodes) {
      const recordId = path.at(-1)
      const isShown = path.some((_, depth) => instances.has(path.slice(0, depth).join('/')))
      if (!recordId || isShown) continue
      layers.set(recordId, nodeId)
      if (mainComponentId !== null) instances.add(path.join('/'))
    }
  }
  return layers
}
