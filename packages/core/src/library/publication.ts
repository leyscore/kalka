import {
  KALKA_PLUGIN_DATA,
  readPluginData,
  withPluginData,
  type SceneGraph,
  type SourceLibraryPublication
} from '@kalka/scene-graph'

const FIELD = KALKA_PLUGIN_DATA.sourceLibraryPublication

/** The library a document was last published as, kept in the document itself. */
export function readSourceLibraryPublication(graph: SceneGraph): SourceLibraryPublication | null {
  return readPluginData(graph.getNode(graph.rootId)?.pluginData, FIELD) ?? null
}

/** Notes in the document which library, and which revision of it, it was published as. */
export function writeSourceLibraryPublication(
  graph: SceneGraph,
  publication: SourceLibraryPublication
): void {
  const root = graph.getNode(graph.rootId)
  if (!root) return
  const pluginData = withPluginData(root.pluginData, FIELD, publication)
  graph.updateNode(root.id, { pluginData })
}
