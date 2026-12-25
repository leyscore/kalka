import * as v from 'valibot'

import {
  jsonPluginDataField,
  readPluginData,
  withPluginData,
  writtenArtboard,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/** Which component of which app an artboard draws, and with what. The app's folder is not said. */
const LinkSchema = v.object({
  project: v.string(),
  component: v.string(),
  props: v.record(v.string(), v.union([v.string(), v.number(), v.boolean()]))
})
export type ComponentLink = v.InferOutput<typeof LinkSchema>

const FIELD = jsonPluginDataField('appComponent', 'content', LinkSchema)

export const componentLink = (layer: Pick<SceneNode, 'pluginData'>): ComponentLink | undefined =>
  readPluginData(layer.pluginData, FIELD)

/** A layer's fields with the component it draws. */
export const linkedTo = (layer: Pick<SceneNode, 'pluginData'>, link: ComponentLink) => ({
  pluginData: withPluginData(layer.pluginData, FIELD, link)
})

/** The component of an app that a layer is part of, by the artboard that draws it. */
export function componentAround(
  graph: SceneGraph,
  layer: SceneNode
): { artboard: SceneNode; link: ComponentLink } | null {
  const artboard = writtenArtboard(graph, layer)
  const link = artboard && componentLink(artboard)
  return artboard && link ? { artboard, link } : null
}
