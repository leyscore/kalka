import type { NodeType, SceneGraph } from '@kalka/scene-graph'

import { fieldsFromProps, type Fields, type Props } from '../fields'
import { ownText, type TreeNode } from '../tree'
import { componentFields, componentScope } from './component-properties'
import { VariableReader, type Bindings } from './variables'

/** What an element sets on its layer: fields, and the variables that drive some of them. */
export interface ElementFields {
  fields: Fields
  bindings: Bindings
  /** The element's props with variables replaced by their values. */
  props: Props
}

/** The first of these an element without text of its own has is its text. */
const TEXT_PROPS = ['text', 'characters', 'content', 'label', 'value', 'title']

function textOf(tree: TreeNode, props: Props): string | undefined {
  const written = ownText(tree)
  if (written) return written
  const prop = TEXT_PROPS.find((name) => props[name] != null)
  const value = prop && props[prop]
  return typeof value === 'string' ? value : undefined
}

/** Reads elements into scene fields, without changing the graph they are read for. */
export class ElementReader {
  private readonly variables: VariableReader

  constructor(private readonly graph: SceneGraph) {
    this.variables = new VariableReader(graph)
  }

  /** What `tree` sets on a layer of `type` placed in `parentId`. */
  read(tree: TreeNode, type: NodeType, parentId: string): ElementFields {
    const isText = type === 'TEXT'
    const { props, bindings } = this.variables.resolve(tree.props, isText, parentId)
    const parentLayout = this.graph.getNode(parentId)?.layoutMode ?? 'NONE'
    const fields = fieldsFromProps(props, isText, parentLayout)
    const text = isText ? textOf(tree, props) : undefined
    if (text !== undefined) fields.text = text
    if (props.properties !== undefined || props.propertyRefs !== undefined)
      Object.assign(fields, componentFields(props, type, componentScope(this.graph, parentId)))
    return { fields, bindings, props }
  }
}
