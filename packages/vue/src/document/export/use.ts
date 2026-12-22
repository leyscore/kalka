import { computed, type Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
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

/** What the panel exports: the selected layers, or the page when nothing is selected. */
function useExportTarget(editor: Editor) {
  const { state } = editor
  const nameOf = (id: string) => editor.graph.getNode(id)?.name

  const selectedIds = useStableSceneComputed(() => [...state.selectedIds])
  const hasSelection = computed(() => selectedIds.value.length > 0)
  const selectedNodeName = useSceneComputed(() => {
    const [id, ...others] = selectedIds.value
    if (!id) return null
    return others.length > 0 ? `${others.length + 1} layers` : (nameOf(id) ?? 'Export')
  })
  const currentPageName = useSceneComputed(() => nameOf(state.currentPageId) ?? 'Page')

  return {
    selectedIds,
    selectedNodeName,
    currentPageName,
    hasSelection,
    activeTarget: computed<ExportPanelTarget>(() => (hasSelection.value ? 'selection' : 'page')),
    activeName: computed(() => selectedNodeName.value ?? currentPageName.value),
    targetIds: useStableSceneComputed(() =>
      hasSelection.value ? selectedIds.value : [state.currentPageId]
    )
  }
}

/** The export settings the targets keep. An edit reaches every one of them in one undo step. */
function useKeptSettings(editor: Editor, targetIds: Readonly<Ref<string[]>>) {
  const settingsOf = (id: string) => editor.graph.getNode(id)?.exportSettings ?? []

  /** Edits every target's own list, and the copy in its plugin data that `.fig` files carry. */
  function edit(label: string, change: ExportSettingsEdit) {
    const layers = targetIds.value.flatMap((id) => editor.graph.getNode(id) ?? [])
    editor.undo.runBatch(label, () => {
      for (const layer of layers) {
        const exportSettings = change(layer.exportSettings)
        const kept = exportSettings.length > 0 ? exportSettings : undefined
        const pluginData = withPluginData(layer.pluginData, KALKA_PLUGIN_DATA.exportSettings, kept)
        editor.updateNodeWithUndo(layer.id, { exportSettings, pluginData }, label)
      }
    })
  }

  return {
    /** The settings shown: the first target's, copied, as the graph changes its own in place. */
    activeSettings: useStableSceneComputed(() => structuredClone(settingsOf(targetIds.value[0]))),
    /** Some target keeps other settings than the ones shown. */
    mixed: useSceneComputed(() => {
      const [first, ...others] = targetIds.value.map(settingsOf)
      return others.some((settings) => !sameSettings(first, settings))
    }),
    edits: {
      addSetting: () => edit('Add export setting', addExportSetting),
      removeSetting: (index: number) => edit('Remove export setting', removeExportSetting(index)),
      updateScale: (index: number, scale: number) =>
        edit('Update export scale', changeExportSetting(index, { scale })),
      updateFormat: (index: number, format: ExportFormatId) =>
        edit('Update export format', changeExportSetting(index, { format }))
    }
  }
}

/** The export panel: what is exported, under what name, and the export settings kept on it. */
export function useExport() {
  const editor = useEditor()
  const target = useExportTarget(editor)
  const { edits, ...settings } = useKeptSettings(editor, target.targetIds)

  return {
    editor,
    ...target,
    ...settings,
    ...edits,
    // The same edits under the target's name: both act on what the panel exports.
    addSelectionSetting: edits.addSetting,
    addPageSetting: edits.addSetting,
    removeSelectionSetting: edits.removeSetting,
    removePageSetting: edits.removeSetting,
    updateSelectionScale: edits.updateScale,
    updatePageScale: edits.updateScale,
    updateSelectionFormat: edits.updateFormat,
    updatePageFormat: edits.updateFormat,

    formats: EXPORT_FORMATS,
    formatOptions: EXPORT_FORMAT_OPTIONS,
    formatSupportsScale,
    scales: EXPORT_SCALES,
    minScale: MIN_EXPORT_SCALE,
    maxScale: MAX_EXPORT_SCALE,
    clampExportScale
  }
}
