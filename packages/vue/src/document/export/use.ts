import { computed } from 'vue'

import {
  KALKA_PLUGIN_DATA,
  MAX_EXPORT_SCALE,
  MIN_EXPORT_SCALE,
  clampExportScale,
  withPluginData
} from '@kalka/scene-graph'
import type { ExportFormatId, ExportSetting } from '@kalka/scene-graph'

import {
  EXPORT_FORMATS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_SCALES,
  addExportSetting,
  changeExportSetting,
  formatSupportsScale,
  removeExportSetting,
  type ExportSettingsEdit
} from '#vue/document/export/settings'
import { useEditor } from '#vue/editor/context'
import { useSceneComputed, useStableSceneComputed } from '#vue/internal/scene-computed/use'

export type { ExportFormatId, ExportSetting }
export type { ExportFormatOption } from '#vue/document/export/settings'

export type ExportPanelTarget = 'selection' | 'page'

function sameSettings(a: readonly ExportSetting[], b: readonly ExportSetting[]): boolean {
  return (
    a.length === b.length &&
    a.every(({ format, scale }, at) => b[at].format === format && b[at].scale === scale)
  )
}

/**
 * The export panel: what is exported (the selected layers, or the page when nothing is), under
 * what name, and the export settings kept on it. An edit reaches every target in one undo step.
 */
export function useExport() {
  const editor = useEditor()
  const { state } = editor
  const nameOf = (id: string) => editor.graph.getNode(id)?.name
  const settingsOf = (id: string) => editor.graph.getNode(id)?.exportSettings ?? []

  const selectedIds = useStableSceneComputed(() => [...state.selectedIds])
  const hasSelection = computed(() => selectedIds.value.length > 0)
  const activeTarget = computed<ExportPanelTarget>(() =>
    hasSelection.value ? 'selection' : 'page'
  )
  const targetIds = useStableSceneComputed(() =>
    hasSelection.value ? selectedIds.value : [state.currentPageId]
  )

  const selectedNodeName = useSceneComputed(() => {
    const [id, ...others] = selectedIds.value
    if (!id) return null
    return others.length > 0 ? `${others.length + 1} layers` : (nameOf(id) ?? 'Export')
  })
  const currentPageName = useSceneComputed(() => nameOf(state.currentPageId) ?? 'Page')
  const activeName = computed(() => selectedNodeName.value ?? currentPageName.value)

  /** The settings shown: the first target's, copied, as the graph changes its own in place. */
  const activeSettings = useStableSceneComputed(() =>
    structuredClone(settingsOf(targetIds.value[0]))
  )
  /** Some target keeps other settings than the ones shown. */
  const mixed = useSceneComputed(() => {
    const [first, ...others] = targetIds.value.map(settingsOf)
    return others.some((settings) => !sameSettings(first, settings))
  })

  /** Edits every target's own list, and the copy in its plugin data that `.fig` files carry. */
  function edit(label: string, change: ExportSettingsEdit) {
    editor.undo.runBatch(label, () => {
      for (const id of targetIds.value) {
        const node = editor.graph.getNode(id)
        if (!node) continue
        const exportSettings = change(node.exportSettings)
        const kept = exportSettings.length > 0 ? exportSettings : undefined
        const pluginData = withPluginData(node.pluginData, KALKA_PLUGIN_DATA.exportSettings, kept)
        editor.updateNodeWithUndo(id, { exportSettings, pluginData }, label)
      }
    })
  }

  const addSetting = () => edit('Add export setting', addExportSetting)
  const removeSetting = (index: number) => edit('Remove export setting', removeExportSetting(index))
  const updateScale = (index: number, scale: number) =>
    edit('Update export scale', changeExportSetting(index, { scale }))
  const updateFormat = (index: number, format: ExportFormatId) =>
    edit('Update export format', changeExportSetting(index, { format }))

  return {
    editor,
    scales: EXPORT_SCALES,
    minScale: MIN_EXPORT_SCALE,
    maxScale: MAX_EXPORT_SCALE,
    clampExportScale,
    formats: EXPORT_FORMATS,
    formatOptions: EXPORT_FORMAT_OPTIONS,
    formatSupportsScale,

    selectedIds,
    hasSelection,
    activeTarget,
    targetIds,
    selectedNodeName,
    currentPageName,
    activeName,
    activeSettings,
    mixed,

    addSetting,
    removeSetting,
    updateScale,
    updateFormat,
    // The same edits under the target's name: both act on what the panel exports.
    addSelectionSetting: addSetting,
    addPageSetting: addSetting,
    removeSelectionSetting: removeSetting,
    removePageSetting: removeSetting,
    updateSelectionScale: updateScale,
    updatePageScale: updateScale,
    updateSelectionFormat: updateFormat,
    updatePageFormat: updateFormat
  }
}
