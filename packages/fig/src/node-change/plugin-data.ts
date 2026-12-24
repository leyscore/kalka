import type { NodeChange, Paint } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import {
  canonicalPluginId,
  clampExportScale,
  effectBindingField,
  KALKA_PLUGIN_DATA,
  KALKA_PLUGIN_ID,
  type ExportFormatId,
  type ExportSetting,
  type PluginDataEntry,
  type PluginDataField,
  type PluginRelaunchDataEntry,
  type SceneNode
} from '@kalka/scene-graph'

import {
  effectVariableFields,
  referencesVariable,
  resolveVariableConsumptionEntry,
  VARIABLE_BINDING_FIELDS_INVERSE,
  variableConsumptionEntries
} from './variable/bindings'

/** What Kalka keeps on a record under one of its own keys, or undefined if it is not there. */
export function readNodeChangePluginData<T>(
  { pluginData = [] }: Pick<NodeChange, 'pluginData'>,
  field: PluginDataField<T>
): T | undefined {
  const isField = ({ pluginID, key }: (typeof pluginData)[number]) =>
    key === field.key && canonicalPluginId(pluginID) === KALKA_PLUGIN_ID
  return field.decode(pluginData.find(isField)?.value)
}

/** Every plugin's data on a record. */
export function extractPluginData({ pluginData = [] }: NodeChange): PluginDataEntry[] {
  return pluginData.map(({ pluginID, key, value }) => ({
    pluginId: canonicalPluginId(pluginID),
    key,
    value
  }))
}

/** The buttons plugins left on a layer. */
export function extractPluginRelaunchData(nc: NodeChange): PluginRelaunchDataEntry[] {
  return (nc.pluginRelaunchData ?? []).map(({ pluginID, command, message, isDeleted }) => ({
    pluginId: canonicalPluginId(pluginID),
    command,
    message,
    isDeleted
  }))
}

export function extractTextPathBox(nc: NodeChange): SceneNode['textPathBox'] {
  return readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.textPathBox) ?? null
}

export function extractLibrarySource(nc: NodeChange): SceneNode['librarySource'] {
  return readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.librarySource) ?? null
}

/** The element a layer is in HTML, which Figma has no fields for. */
export function extractHTMLElement(
  nc: NodeChange
): Pick<SceneNode, 'htmlTag' | 'htmlClasses' | 'keptHTML'> {
  const { htmlTag, htmlClasses, keptHTML } = KALKA_PLUGIN_DATA
  return {
    htmlTag: readNodeChangePluginData(nc, htmlTag) ?? null,
    htmlClasses: readNodeChangePluginData(nc, htmlClasses) ?? [],
    keptHTML: readNodeChangePluginData(nc, keptHTML) ?? []
  }
}

/** The CSS a layer has beyond its fields. */
export function extractStyle(nc: NodeChange): Pick<SceneNode, 'style'> {
  return { style: readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.style) ?? {} }
}

/**
 * The variables a record binds its layer's fields to, by field, such as `opacity` or
 * `fills/0/color`. Figma's own fields win over what Kalka kept beside them, and clear it where
 * they hold a value instead of a variable.
 */
export function extractBoundVariables(nc: NodeChange): Record<string, string> {
  const kept = readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.boundVariables) ?? {}
  const bound = new Map(Object.entries(kept))
  for (const entry of variableConsumptionEntries(nc)) {
    const binding = resolveVariableConsumptionEntry(entry)
    const { variableField = '', variableData } = entry
    if (binding) bound.set(binding.field, binding.variableId)
    else if (!referencesVariable(variableData?.dataType))
      bound.delete(VARIABLE_BINDING_FIELDS_INVERSE[variableField])
  }

  const bind = (field: string, data: Paint['colorVar']) => {
    const guid = data?.value?.alias?.guid
    if (guid) bound.set(field, guidToString(guid))
  }
  for (const [index, { colorVar }] of (nc.fillPaints ?? []).entries())
    bind(`fills/${index}/color`, colorVar)
  for (const [index, { colorVar }] of (nc.strokePaints ?? []).entries())
    bind(`strokes/${index}/color`, colorVar)
  for (const [index, effect] of (nc.effects ?? []).entries())
    for (const [part, data] of effectVariableFields(effect))
      bind(effectBindingField(index, part), data)
  return Object.fromEntries(bound)
}

/** The image types of Figma's export settings, which older files number in this order. */
const EXPORT_FORMATS = new Map<unknown, ExportFormatId>(
  Object.entries({ PNG: 'png', JPEG: 'jpg', SVG: 'svg', PDF: 'pdf' } as const).flatMap(
    ([name, format], index) => [
      [name, format],
      [index, format]
    ]
  )
)

/** `CONTENT_SCALE` and its number: the constraint that scales, where others fix a side. */
const SCALE_CONSTRAINTS: ReadonlySet<unknown> = new Set(['CONTENT_SCALE', 0])

function isObject(value: unknown): value is Partial<Record<string, unknown>> {
  return typeof value === 'object' && value !== null
}

/** The scale an export asks for, within what Kalka exports: a damaged file may ask for any. */
function exportScale(constraint: unknown): number {
  if (!isObject(constraint) || !SCALE_CONSTRAINTS.has(constraint.type)) return 1
  const { value } = constraint
  return typeof value === 'number' && Number.isFinite(value) ? clampExportScale(value) : 1
}

/** A layer's export settings: those Kalka kept, or else Figma's in the formats Kalka exports. */
export function extractExportSettings(nc: NodeChange): ExportSetting[] {
  const kept = readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.exportSettings)
  if (kept) return kept
  return (nc.exportSettings ?? []).flatMap((setting: unknown) => {
    if (!isObject(setting)) return []
    const format = EXPORT_FORMATS.get(setting.imageType)
    return format ? [{ scale: exportScale(setting.constraint), format }] : []
  })
}
