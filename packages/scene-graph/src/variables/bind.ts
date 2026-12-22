import { omit, pickBy } from 'es-toolkit/object'

import type { SceneGraph } from '../index'
import { setInstanceOverride } from '../instance-overrides'
import { isInstance } from '../tree'
import type { SceneNode, VariableType } from '../types'
import { variableBindingOwner, type BoundLayerList } from './bindings'
import {
  BOOLEAN_BINDING_FIELDS,
  isNumericVariableBindingField,
  parseEffectBindingField,
  STRING_BINDING_FIELDS
} from './fields'

/** What can be bound at a field: the variables that fit, and the list that it is in, if any. */
interface BindingTarget {
  type: VariableType
  /** What an error calls the field. */
  kind: string
  item?: { list: BoundLayerList; index: number }
}

const PAINT_COLOR = /^(fills|strokes)\/(\d+)\/color$/

function bindingTarget(field: string): BindingTarget {
  if (isNumericVariableBindingField(field)) return { type: 'FLOAT', kind: 'scalar' }
  if (STRING_BINDING_FIELDS.has(field)) return { type: 'STRING', kind: 'string' }
  if (BOOLEAN_BINDING_FIELDS.has(field)) return { type: 'BOOLEAN', kind: 'boolean' }
  const effect = parseEffectBindingField(field)
  if (effect) {
    const type = effect.property === 'color' ? 'COLOR' : 'FLOAT'
    return { type, kind: 'effect', item: { list: 'effects', index: effect.index } }
  }
  const paint = PAINT_COLOR.exec(field)
  if (!paint) throw new Error(`Unknown binding field "${field}"`)
  const list = paint[1] === 'fills' ? 'fills' : 'strokes'
  return { type: 'COLOR', kind: 'color', item: { list, index: Number(paint[2]) } }
}

type Bindings = Pick<SceneNode, 'boundVariables' | 'variableBindingScales'>

/** Sets what a layer is bound to, without taking it for an edit of the fields themselves. */
function writeBindings(
  graph: SceneGraph,
  node: SceneNode,
  bindings: Bindings,
  beforeEvent?: () => void
): void {
  graph.willChangeNode(node)
  graph.setNodeFieldsRaw(node.id, bindings)
  beforeEvent?.()
  const { boundVariables, variableBindingScales } = bindings
  const changes = {
    boundVariables: { ...boundVariables },
    variableBindingScales: { ...variableBindingScales }
  }
  graph.emitter.emit('node:updated', node.id, changes, {})
}

/** Notes, in the instances that hold a layer, that its bindings are no longer the component's. */
function noteOverride(graph: SceneGraph, node: SceneNode, field: string): void {
  const outer = variableBindingOwner(graph, node)
  if (!isInstance(outer)) return
  const inner = graph.closest(node.id, isInstance)
  for (const { id, instanceOverrides } of inner ? [inner, outer] : [outer])
    setInstanceOverride(instanceOverrides, id, node.id, 'boundVariables')
  const variableId = graph.getNode(node.id)?.boundVariables[field] ?? null
  const perField = `boundVariables/${field}`
  setInstanceOverride(outer.instanceOverrides, outer.id, node.id, perField, variableId)
}

/** Has a layer's field follow a variable. Throws when the variable can't be bound to it. */
export function bindVariable(
  graph: SceneGraph,
  nodeId: string,
  field: string,
  variableId: string
): void {
  const node = graph.getNode(nodeId)
  if (!node) return
  const variable = graph.variables.get(variableId)
  if (!variable) throw new Error(`Variable "${variableId}" not found`)
  const { type, kind, item } = bindingTarget(field)
  if (variable.type !== type)
    throw new Error(`Cannot bind ${variable.type} variable to ${kind} field "${field}"`)
  if (item && item.index >= node[item.list].length) {
    const { list, index } = item
    throw new Error(`Index ${index} out of range for ${list} (length ${node[list].length})`)
  }

  // Files can bind a whole list of paints, which a binding of one of them takes the place of.
  const replaced = kind === 'color' && item ? [item.list] : []
  const boundVariables = { ...omit(node.boundVariables, replaced), [field]: variableId }
  const variableBindingScales = { ...node.variableBindingScales }
  if (type === 'FLOAT' && !item) variableBindingScales[field] = assignedScale(graph, node, field)
  writeBindings(graph, node, { boundVariables, variableBindingScales }, () =>
    noteOverride(graph, node, field)
  )
}

/** By how much the instance that holds a layer was scaled, for a variable set there. */
function assignedScale(graph: SceneGraph, node: SceneNode, field: string): number {
  return variableBindingOwner(graph, node).variableAssignmentScales[field] ?? 1
}

/** Has a layer's field keep the value that it has. */
export function unbindVariable(graph: SceneGraph, nodeId: string, field: string): void {
  const node = graph.getNode(nodeId)
  if (!node || !(field in node.boundVariables)) return
  const bindings: Bindings = {
    boundVariables: omit(node.boundVariables, [field]),
    variableBindingScales: omit(node.variableBindingScales, [field])
  }
  writeBindings(graph, node, bindings, () => noteOverride(graph, node, field))
}

/** Unbinds a variable that is deleted from every layer. */
export function forgetVariable(graph: SceneGraph, variableId: string): void {
  for (const node of graph.nodesSetting('boundVariables')) {
    if (!Object.values(node.boundVariables).includes(variableId)) continue
    const boundVariables = pickBy(node.boundVariables, (id) => id !== variableId)
    const variableBindingScales = pickBy(
      node.variableBindingScales,
      (_, field) => field in boundVariables
    )
    writeBindings(graph, node, { boundVariables, variableBindingScales } as Bindings)
  }
}
