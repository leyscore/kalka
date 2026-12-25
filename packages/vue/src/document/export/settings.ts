import { BUILTIN_IO_FORMATS, IORegistry, type BuiltinIOFormatId } from '@kalka/core/io'
import { EXPORT_FORMAT_IDS, clampExportScale } from '@kalka/scene-graph'
import type { ExportFormatId, ExportSetting } from '@kalka/scene-graph'

import type { Option } from '#vue/shared/options'

/**
 * A layer's export settings are a list of files to write, each a format and a scale. These are
 * the edits of one list, free of the editor: they return the list to keep.
 */
export type ExportSettingsEdit = (settings: readonly ExportSetting[]) => ExportSetting[]

const FIRST_SETTING: ExportSetting = { scale: 1, format: 'png' }

/** Adds a file like the last one at twice its scale (1x, 2x, 4x…), or a first PNG at 1x. */
export const addExportSetting: ExportSettingsEdit = (settings) => {
  const last = settings.at(-1)
  const added = last ? { ...last, scale: clampExportScale(last.scale * 2) } : { ...FIRST_SETTING }
  return [...settings, added]
}

export function removeExportSetting(index: number): ExportSettingsEdit {
  return (settings) => settings.toSpliced(index, 1)
}

/** Changes one file's format or scale; a scale is held to what an export can draw. */
export function changeExportSetting(
  index: number,
  { format, scale }: Partial<ExportSetting>
): ExportSettingsEdit {
  const change = {
    ...(format !== undefined && { format }),
    ...(scale !== undefined && { scale: clampExportScale(scale) })
  }
  return (settings) =>
    settings.map((setting, at) => (at === index ? { ...setting, ...change } : setting))
}

/** The scales the panel suggests; any other can be typed. */
export const EXPORT_SCALES = [0.5, 0.75, 1, 1.5, 2, 3, 4] as const

/** Formats a layer can keep, each of which has a writer. */
export const EXPORT_FORMATS = EXPORT_FORMAT_IDS satisfies readonly BuiltinIOFormatId[]

export type ExportFormatOption = Option<ExportFormatId>

const writers = new IORegistry(BUILTIN_IO_FORMATS)

/** The formats by the extension people know them by: PNG, JPG, PPTX… A project by its framework. */
export const EXPORT_FORMAT_OPTIONS = EXPORT_FORMATS.map((value): ExportFormatOption => {
  const { category, label = value, extensions = [] } = writers.getFormat(value) ?? {}
  const [extension = value] = extensions
  return { value, label: category === 'project' ? label : extension.toUpperCase() }
})

/** Whether the format has pixels to scale, unlike a vector or a page. */
export function formatSupportsScale(format: ExportFormatId): boolean {
  return Boolean(writers.getFormat(format)?.exportOptions?.scale)
}
