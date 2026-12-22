import type { SceneNode } from '@kalka/scene-graph'

import type { LayerHandle } from './layer'
import type { MethodTable } from './property'

type Entry = SceneNode['pluginData'][number]

/** Scripts have no plugin ID of their own, so what they keep privately is filed under Kalka's. */
const PRIVATE = 'kalka'

const isPrivate =
  (key: string) =>
  (entry: Entry): boolean =>
    entry.pluginId === PRIVATE && entry.key === key

/**
 * The key an entry has among those shared under `namespace`, undefined for any other entry. Files
 * hold shared data as `namespace/key`; an entry of another plugin without that prefix is read as
 * shared too, but one of Kalka's is private.
 */
function sharedKey({ pluginId, key }: Entry, namespace: string): string | undefined {
  if (pluginId !== namespace) return undefined
  if (key.startsWith(`${namespace}/`)) return key.slice(namespace.length + 1)
  return namespace === PRIVATE ? undefined : key
}

const isShared =
  (namespace: string, key: string) =>
  (entry: Entry): boolean =>
    sharedKey(entry, namespace) === key

const read = ({ node }: LayerHandle, matches: (entry: Entry) => boolean): string =>
  node.pluginData.find(matches)?.value ?? ''

/** Puts `entry` in place of those that match; an empty value only clears them, as in Figma. */
function write(layer: LayerHandle, matches: (entry: Entry) => boolean, entry: Entry): void {
  layer.requireEditable()
  const others = layer.node.pluginData.filter((current) => !matches(current))
  const pluginData = entry.value === '' ? others : [...others, entry]
  layer.scene.updateNode(layer.id, { pluginData })
}

/** Figma's plugin data: strings a script keeps on a layer, for itself or shared by namespace. */
export const pluginDataMethods = {
  getPluginData: (layer, key: string): string => read(layer, isPrivate(key)),
  setPluginData: (layer, key: string, value: string): void =>
    write(layer, isPrivate(key), { pluginId: PRIVATE, key, value }),
  getPluginDataKeys: ({ node }): string[] =>
    node.pluginData
      .filter((entry) => entry.pluginId === PRIVATE && sharedKey(entry, PRIVATE) === undefined)
      .map(({ key }) => key),

  getSharedPluginData: (layer, namespace: string, key: string): string =>
    read(layer, isShared(namespace, key)),
  setSharedPluginData: (layer, namespace: string, key: string, value: string): void =>
    write(layer, isShared(namespace, key), {
      pluginId: namespace,
      key: `${namespace}/${key}`,
      value
    }),
  getSharedPluginDataKeys: ({ node }, namespace: string): string[] =>
    node.pluginData.map((entry) => sharedKey(entry, namespace)).filter((key) => key !== undefined)
} satisfies MethodTable
