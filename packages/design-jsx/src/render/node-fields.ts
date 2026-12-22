import { omit } from 'es-toolkit/object'

import {
  createDefaultNode,
  type NodeType,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { elementWith, type JSXAttributeSource } from '../source/attributes'
import { evaluateDesignJSX } from '../source/evaluate'
import { ElementReader } from './element'
import type { Bindings } from './variables'

/** A layer as attributes describe it, without its identity or its place in the tree. */
export interface JSXNodeFields {
  /** All its fields; those the attributes say nothing about have their defaults. */
  fields: Partial<SceneNode>
  /** Variable IDs by the field they drive. */
  bindings: Bindings
}

/**
 * What a `type` layer in `parentId` looks like with these attributes, without drawing it.
 * Comparing two of these shows what changing the attributes changes, so an edit can leave
 * alone what JSX does not say.
 */
export function jsxNodeFields(
  graph: SceneGraph,
  type: NodeType,
  attributes: JSXAttributeSource[],
  parentId: string
): JSXNodeFields {
  const element = elementWith(attributes.map(({ source }) => source).join(' '))
  const tree = evaluateDesignJSX(element)
  if (!tree) throw new Error(`Invalid JSX attributes: ${element}`)
  const { fields, bindings } = new ElementReader(graph).read(tree, type, parentId)
  const blank = createDefaultNode(() => '', type)
  return { fields: { ...omit(blank, ['id', 'parentId', 'childIds']), ...fields }, bindings }
}
