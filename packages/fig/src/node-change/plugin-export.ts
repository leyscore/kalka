import { isEmptyObject } from 'es-toolkit/predicate'

import type { PluginData, PluginRelaunchData } from '@kalka/kiwi/fig/codec'
import {
  hasPluginData,
  KALKA_PLUGIN_DATA,
  withPluginData,
  type PluginDataEntry,
  type PluginDataField,
  type PluginRelaunchDataEntry,
  type SceneNode
} from '@kalka/scene-graph'

import { readEffectiveFigmaRawField } from '../source-metadata'

type HoldsPluginData = Pick<SceneNode, 'pluginData'>

/** Writes a value into a layer's plugin data, or takes it out when the layer has none. */
export function keepPluginData<T>(
  node: HoldsPluginData,
  field: PluginDataField<T>,
  value: T | null | undefined
): void {
  node.pluginData = withPluginData(node.pluginData, field, value ?? undefined)
}

/** Keeps a layer's export settings, unless Figma's own field on its record already holds them. */
export function applyExportSettingsPluginData(
  node: Pick<SceneNode, 'exportSettings' | 'pluginData' | 'source'>
): void {
  const { exportSettings, pluginData } = node
  if (exportSettings.length === 0) return
  const field = KALKA_PLUGIN_DATA.exportSettings
  const inFigmaField = Array.isArray(readEffectiveFigmaRawField(node, 'exportSettings'))
  if (hasPluginData(pluginData, field) || !inFigmaField) keepPluginData(node, field, exportSettings)
}

/**
 * Keeps the box a text path is laid out in. Figma has no field for it, and the size of a layer
 * that was widened on import and resized since does not tell it.
 */
export function applyTextPathBoxPluginData(
  node: Pick<SceneNode, 'textPathBox' | 'pluginData'>
): void {
  if (node.textPathBox) keepPluginData(node, KALKA_PLUGIN_DATA.textPathBox, node.textPathBox)
}

export function applyHTMLElementPluginData(node: SceneNode): void {
  const { htmlTag, htmlClasses, keptHTML } = node
  keepPluginData(node, KALKA_PLUGIN_DATA.htmlTag, htmlTag)
  keepPluginData(node, KALKA_PLUGIN_DATA.htmlClasses, htmlClasses.length > 0 ? htmlClasses : null)
  keepPluginData(node, KALKA_PLUGIN_DATA.keptHTML, keptHTML.length > 0 ? keptHTML : null)
}

export function applyStylePluginData(node: SceneNode): void {
  keepPluginData(node, KALKA_PLUGIN_DATA.style, isEmptyObject(node.style) ? null : node.style)
}

export function applyLibrarySourcePluginData(node: SceneNode): void {
  keepPluginData(node, KALKA_PLUGIN_DATA.librarySource, node.librarySource)
}

/** Plugin data as a record holds it. */
export function mergePluginData(entries: PluginDataEntry[]): PluginData[] {
  return entries.map(({ pluginId: pluginID, key, value }) => ({ pluginID, key, value }))
}

/** The buttons plugins leave on a layer, as a record holds them. */
export function serializePluginRelaunchData(
  entries: PluginRelaunchDataEntry[]
): PluginRelaunchData[] {
  return entries.map(({ pluginId: pluginID, command, message, isDeleted }) => ({
    pluginID,
    command,
    message,
    isDeleted
  }))
}
