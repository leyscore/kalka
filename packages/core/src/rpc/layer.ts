import { mapValues, pick } from 'es-toolkit/object'

import type { SceneNode } from '@kalka/scene-graph'

import type { RPCCommand, RPCFailure } from './command'
import { boxOf, identify, type LayerIdentity, type PlacedLayer } from './layers'

const TEXT_SHOWN = 200

/** What the answer says about a layer as the document stores it. */
const STORED = [
  'visible',
  'locked',
  'opacity',
  'rotation',
  'fills',
  'strokes',
  'effects',
  'cornerRadius',
  'blendMode',
  'layoutMode',
  'layoutDirection',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'textDirection'
] as const satisfies ReadonlyArray<keyof SceneNode>

export interface NodeArgs {
  id: string
}

export interface NodeResult extends PlacedLayer, Pick<SceneNode, (typeof STORED)[number]> {
  /** The start of what a text layer says; null when it says nothing. */
  text: string | null
  parent: LayerIdentity | null
  /** How many layers sit directly inside. */
  children: number
  /** The variable behind each bound property, by name, or by id when it is gone. */
  boundVariables: Record<string, string>
}

const shorten = (text: string): string =>
  text.length > TEXT_SHOWN ? `${text.slice(0, TEXT_SHOWN)}…` : text

export const nodeCommand: RPCCommand<NodeArgs, NodeResult | RPCFailure> = {
  name: 'node',
  execute(graph, { id }) {
    const layer = graph.getNode(id)
    if (!layer) return { error: `Node "${id}" not found` }
    const parent = graph.getNode(layer.parentId ?? '')
    return {
      ...identify(layer),
      ...boxOf(layer),
      ...pick(layer, [...STORED]),
      text: shorten(layer.text) || null,
      parent: parent ? identify(parent) : null,
      children: layer.childIds.length,
      boundVariables: mapValues(
        layer.boundVariables,
        (variable) => graph.variables.get(variable)?.name ?? variable
      )
    }
  }
}
