import type { SceneGraph } from '../index'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { KALKA_PLUGIN_DATA } from '../plugin-data/fields'
import type { VariableCollection } from '../types'
import type { Tweaks } from './model'

/** The tweaks a collection holds, if it is an artboard's tweak collection. */
export function collectionTweaks(collection: VariableCollection | undefined): Tweaks | undefined {
  return collection ? readPluginData(collection.pluginData, KALKA_PLUGIN_DATA.tweaks) : undefined
}

/** A collection's plugin data with its tweaks replaced; `undefined` removes them. */
export function withTweaks(collection: VariableCollection, tweaks: Tweaks | undefined) {
  return withPluginData(collection.pluginData ?? [], KALKA_PLUGIN_DATA.tweaks, tweaks)
}

/** The collection holding an artboard's tweaks, and the tweaks. */
export function findArtboardTweaks(
  graph: SceneGraph,
  artboardId: string
): { collection: VariableCollection; tweaks: Tweaks } | undefined {
  for (const collection of graph.variableCollections.values()) {
    const tweaks = collectionTweaks(collection)
    if (tweaks?.artboardId === artboardId) return { collection, tweaks }
  }
  return undefined
}
