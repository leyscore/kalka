import { exportAnnotationCategories, mergePluginData } from '@kalka/fig/node-change'
import type { KiwiNodeChange } from '@kalka/fig/node-change'
import {
  FIGMA_INTER_VERSION,
  isPluginDataEntry,
  KALKA_PLUGIN_DATA,
  withoutPluginData,
  withPluginData,
  type PluginDataField,
  type SceneGraph
} from '@kalka/scene-graph'

const {
  annotationCategories,
  comments,
  cssClasses,
  documentId,
  enabledLibraries,
  frameReviews,
  interVersion,
  projectMemory
} = KALKA_PLUGIN_DATA

/**
 * Keeps on the document's record what Figma has no field for: its CSS classes, comments, frame
 * reviews and project memory, the libraries it enables, the Inter its text uses when that is not
 * Figma's 3.19, and the root's ID, since Figma saves the record itself as `0:0`. Annotation
 * categories go in Figma's own field too, so that Figma shows them.
 */
export function applyDocumentPluginData(
  documentNodeChange: KiwiNodeChange,
  graph: SceneGraph
): void {
  const root = graph.getNode(graph.rootId)
  let entries = root?.pluginData ?? []
  /** Sets an entry, or removes it when there is nothing to keep. */
  const keep = <T>(field: PluginDataField<T>, value: T | null | undefined) => {
    const empty = value === null || (Array.isArray(value) && value.length === 0)
    entries = withPluginData(entries, field, empty ? undefined : value)
  }
  keep(cssClasses, root?.cssClasses)
  keep(comments, root?.comments)
  keep(frameReviews, root?.frameReviews)
  keep(projectMemory, root?.projectMemory)
  keep(annotationCategories, root?.annotationCategories)
  keep(interVersion, graph.interVersion === FIGMA_INTER_VERSION ? null : graph.interVersion)
  // A document with no library enabled keeps the entry it was opened with, whatever it says.
  const opened = entries.filter((entry) => isPluginDataEntry(entry, enabledLibraries)).slice(0, 1)
  const libraries = [...graph.enabledLibraries.values()]
  if (libraries.length > 0) keep(enabledLibraries, libraries)
  else entries = [...withoutPluginData(entries, [enabledLibraries]), ...opened]
  keep(documentId, graph.rootId)
  documentNodeChange.pluginData = mergePluginData(entries)
  exportAnnotationCategories(documentNodeChange, graph)
}
