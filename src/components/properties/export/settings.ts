import { computed, shallowRef, watch } from 'vue'

import type { ExportFormatId, ExportSetting } from '@kalka/scene-graph'
import {
  addExportSetting,
  changeExportSetting,
  removeExportSetting,
  useExport,
  type ExportSettingsEdit
} from '@kalka/vue'

/**
 * The files the Export section writes, and their edits. They are the layers' own export settings,
 * except for a viewer: a document open to view only keeps its layers as they are, so its section
 * edits a list of its own, which starts over from the layers' with each selection.
 */
export function useExportSection(viewOnly: () => boolean) {
  const exporter = useExport()
  const viewerSettings = shallowRef<ExportSetting[]>([])

  watch(
    () => [viewOnly(), exporter.targetIds.value.join(',')],
    () => {
      if (!viewOnly()) return
      const own = exporter.activeSettings.value
      viewerSettings.value = own.length > 0 ? own : addExportSetting([])
    },
    { immediate: true }
  )

  /** Runs an edit on the viewer's list, or on the layers through the editor. */
  function edit(viewerEdit: ExportSettingsEdit, layerEdit: () => void) {
    if (viewOnly()) viewerSettings.value = viewerEdit(viewerSettings.value)
    else layerEdit()
  }

  return {
    ...exporter,
    settings: computed(() => (viewOnly() ? viewerSettings.value : exporter.activeSettings.value)),
    mixed: computed(() => !viewOnly() && exporter.mixed.value),
    add: () => edit(addExportSetting, exporter.addSetting),
    remove: (index: number) =>
      edit(removeExportSetting(index), () => exporter.removeSetting(index)),
    setScale: (index: number, scale: number) =>
      edit(changeExportSetting(index, { scale }), () => exporter.updateScale(index, scale)),
    setFormat: (index: number, format: ExportFormatId) =>
      edit(changeExportSetting(index, { format }), () => exporter.updateFormat(index, format))
  }
}
