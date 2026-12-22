import { compact, uniq } from 'es-toolkit/array'

import { readPluginData, withPluginData } from '../plugin-data/field'
import { KALKA_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode } from '../types'
import type { Icon, IconPaint } from './schema'

type HasPluginData = Pick<SceneNode, 'pluginData'>

/** Which icon a frame draws, if it is one. */
export function readIcon({ pluginData }: HasPluginData): Icon | null {
  return readPluginData(pluginData, KALKA_PLUGIN_DATA.icon) ?? null
}

/** The plugin data that makes a frame draw this icon, or no icon for null. */
export function withIcon({ pluginData }: SceneNode, icon: Icon | null): SceneNode['pluginData'] {
  return withPluginData(pluginData, KALKA_PLUGIN_DATA.icon, icon ?? undefined)
}

/** What to call the layer of an icon: `cat` for `mdi:cat`. */
export function iconLayerName(name: string): string {
  return name.replace(/^[^:]*:/, '')
}

/** Whether an icon's layer still has the name it was given, now or by earlier versions. */
export function isPlacedIconName(layerName: string, name: string): boolean {
  return [iconLayerName(name), `Icon / ${name}`].includes(layerName)
}

/** Which icons these layers draw, without repeats. */
export function iconNames(nodes: Iterable<SceneNode>): string[] {
  return uniq(compact(Array.from(nodes, (node) => readIcon(node)?.name)))
}

/** Which paints of an icon's path take the icon's color. The others have a color of their own. */
export function readIconTint({ pluginData }: SceneNode): readonly IconPaint[] {
  return readPluginData(pluginData, KALKA_PLUGIN_DATA.iconTint) ?? []
}

/** The plugin data that makes these paints of a path take the icon's color. */
export function withIconTint(
  { pluginData }: SceneNode,
  paints: readonly IconPaint[]
): SceneNode['pluginData'] {
  const tint = paints.length > 0 ? Array.from(paints) : undefined
  return withPluginData(pluginData, KALKA_PLUGIN_DATA.iconTint, tint)
}
