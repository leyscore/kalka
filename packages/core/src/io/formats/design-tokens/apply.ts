import { pick, pickBy } from 'es-toolkit/object'
import { isEmptyObject, isEqual } from 'es-toolkit/predicate'

import {
  findInstanceAncestor,
  stylesPageId,
  type SceneGraph,
  type SceneNode,
  type Variable,
  type VariableCollection,
  type VariableValue
} from '@kalka/scene-graph'
import { copyEffects } from '@kalka/scene-graph/copy'
import { randomHex } from '@kalka/scene-graph/random'

import { reconcileVariableLayouts } from '#core/layout/variables'

import type {
  AliasTarget,
  PlannedCollection,
  PlannedValue,
  PlannedVariable,
  TokenImportPlan,
  VariableTraits
} from './plan'
import type { PlannedStyle } from './plan-styles'
import { TEXT_STYLE_FIELDS } from './styles'

/** What an import sets on a variable apart from its values; undefined clears a field. */
export type ImportedTokenFields = VariableTraits & Pick<Variable, 'expressions'>

type NodeChanges = Partial<SceneNode>

/** What an import can say about a mode; what it leaves out stays as it is. */
export interface ModeChanges {
  name?: string
  condition?: string
  isDefault?: true
}

/**
 * How an import changes a document: through the editor, which can undo it, or directly. None of
 * the changes deletes anything.
 */
export interface TokenImportTarget {
  graph: SceneGraph
  add: {
    collection(name: string): VariableCollection
    /** Returns the mode's id, or undefined when it cannot be added. */
    mode(collectionId: string, name: string): string | undefined
    variable(planned: PlannedVariable, collectionId: string): Variable
    style(style: PlannedStyle, fields: NodeChanges): SceneNode
  }
  change: {
    modeAttribute(collectionId: string, name: string): void
    mode(collectionId: string, modeId: string, changes: ModeChanges): void
    value(variableId: string, modeId: string, value: VariableValue): void
    tokenFields(variableId: string, fields: ImportedTokenFields): void
    node(nodeId: string, changes: NodeChanges): void
    binding(nodeId: string, field: string, variableId: string): void
  }
}

export type TokenImportResult = ReturnType<typeof applyTokenImport>

// --- Variables ---

/** A collection an import goes to, with the variable each planned one became. */
interface ImportedCollection {
  planned: PlannedCollection
  id: string
  /** By planned mode. */
  modeIds: string[]
  variables: Variable[]
}

/** The ids of the modes values go to, adding those the collection lacks. */
function importModes(
  target: TokenImportTarget,
  { modes, target: place, modeAttribute }: PlannedCollection,
  id: string
): string[] {
  const isNew = place.kind === 'new'
  // A new collection comes with a mode, which the first planned one takes over.
  let spare = isNew ? target.graph.variableCollections.get(id)?.defaultModeId : undefined
  const modeIds = modes.map((mode) => {
    if (mode.target.kind === 'existing') return mode.target.modeId
    const { name } = mode.target
    if (!spare) return target.add.mode(id, name) ?? ''
    const taken = spare
    spare = undefined
    target.change.mode(id, taken, { name })
    return taken
  })
  for (const [index, { condition }] of modes.entries()) {
    if (condition) target.change.mode(id, modeIds[index], { condition })
  }
  if (isNew) {
    const chosen = modes.findIndex(({ isDefault }) => isDefault)
    if (chosen > 0) target.change.mode(id, modeIds[chosen], { isDefault: true })
    if (modeAttribute) target.change.modeAttribute(id, modeAttribute)
  }
  return modeIds
}

/**
 * Adds the collections and modes, and then every variable without its values, so that values can
 * point at any of them.
 */
function importCollections(target: TokenImportTarget, plan: TokenImportPlan): ImportedCollection[] {
  const collections = plan.collections.map((planned) => {
    const place = planned.target
    const id = place.kind === 'new' ? target.add.collection(place.name).id : place.collectionId
    return { planned, id }
  })
  const withModes = collections.map(({ planned, id }) => {
    return { planned, id, modeIds: importModes(target, planned, id) }
  })
  return withModes.map((collection) => ({
    ...collection,
    variables: collection.planned.variables.map(
      (variable) =>
        target.graph.variables.get(variable.existingId ?? '') ??
        target.add.variable(variable, collection.id)
    )
  }))
}

function aliasedId(
  alias: AliasTarget,
  collections: readonly ImportedCollection[]
): string | undefined {
  if (alias.kind === 'variable') return alias.variableId
  return collections.at(alias.collection)?.variables.at(alias.variable)?.id
}

function valueOf(
  planned: PlannedValue,
  collections: readonly ImportedCollection[]
): VariableValue | undefined {
  if (planned.kind === 'literal') return planned.value
  const aliasId = aliasedId(planned.target, collections)
  return aliasId ? { aliasId } : undefined
}

/** Gives a variable its planned values, leaving alone modes that already have them. */
function importValues(
  target: TokenImportTarget,
  { values }: PlannedVariable,
  { id, valuesByMode }: Variable,
  modeIds: readonly string[],
  collections: readonly ImportedCollection[]
): void {
  for (const [index, planned] of values.entries()) {
    const modeId = modeIds[index]
    const value = planned && valueOf(planned, collections)
    if (!modeId || value === undefined || isEqual(valuesByMode[modeId], value)) continue
    target.change.value(id, modeId, value)
  }
}

/** The fields of a variable whose values are in place, which its expressions resolve to. */
function tokenFields(
  planned: PlannedVariable,
  { description, valuesByMode }: Variable,
  modeIds: readonly string[]
): ImportedTokenFields {
  const fields: ImportedTokenFields = {
    ...pick(planned, ['unit', 'scopes', 'codeSyntax']),
    hiddenFromPublishing: planned.hiddenFromPublishing ?? false,
    description: planned.description ?? description
  }
  const expressions: NonNullable<Variable['expressions']> = {}
  for (const [index, css] of planned.expressions.entries()) {
    const modeId = modeIds[index]
    const resolved = valuesByMode[modeId]
    if (css && typeof resolved === 'number') expressions[modeId] = { css, resolved }
  }
  return isEmptyObject(expressions) ? fields : { ...fields, expressions }
}

function importVariables(target: TokenImportTarget, plan: TokenImportPlan): ImportedCollection[] {
  const collections = importCollections(target, plan)
  for (const { planned, modeIds, variables } of collections) {
    for (const [index, variable] of variables.entries()) {
      const source = planned.variables[index]
      importValues(target, source, variable, modeIds, collections)
      target.change.tokenFields(variable.id, tokenFields(source, variable, modeIds))
    }
  }
  return collections
}

// --- Styles ---

/** The field a layer names its style of each kind in. */
const STYLE_REFERENCE = { TEXT: 'textStyleId', EFFECT: 'effectStyleId' } as const

function changesTo(node: SceneNode, fields: NodeChanges): NodeChanges {
  return pickBy(fields, (value, field) => !isEqual(node[field], value))
}

/**
 * Gives a changed style's new values to the layers that use it. Layers in an instance get them
 * from its component: set on the layer, they would be overrides.
 */
function updateStyleUsers(
  target: TokenImportTarget,
  kind: PlannedStyle['kind'],
  style: SceneNode
): void {
  const styleId = style.source.id
  if (!styleId) return
  const reference = STYLE_REFERENCE[kind]
  const values =
    kind === 'EFFECT' ? { effects: copyEffects(style.effects) } : pick(style, TEXT_STYLE_FIELDS)
  const users = target.graph
    .nodesSetting(reference)
    .filter(
      (node) =>
        node[reference] === styleId &&
        node.id !== style.id &&
        !findInstanceAncestor(target.graph, node.id)
    )
  for (const user of users) {
    const changes = changesTo(user, values)
    // A layer whose styled fields change without its reference is detached from the style.
    if (!isEmptyObject(changes)) target.change.node(user.id, { ...changes, [reference]: styleId })
  }
}

function importStyle(
  target: TokenImportTarget,
  style: PlannedStyle,
  collections: readonly ImportedCollection[]
): string {
  const { kind, name, fields, bindings, existingNodeId } = style
  const existing = existingNodeId ? target.graph.getNode(existingNodeId) : undefined
  const node = existing ?? target.add.style(style, { ...fields, name })
  const changes = existing ? changesTo(existing, fields) : {}
  const isChanged = !isEmptyObject(changes)
  if (isChanged) target.change.node(node.id, changes)
  for (const [field, alias] of Object.entries(bindings)) {
    const variableId = aliasedId(alias, collections)
    const isBound = node.boundVariables[field] === variableId
    if (variableId && !isBound) target.change.binding(node.id, field, variableId)
  }
  if (isChanged) updateStyleUsers(target, kind, node)
  return node.id
}

/**
 * Makes the changes an import plan describes: collections, modes, variables, their values, and
 * then styles, which variables can set fields of. Nothing is deleted.
 */
export function applyTokenImport(target: TokenImportTarget, plan: TokenImportPlan) {
  const collections = importVariables(target, plan)
  return {
    collectionIds: collections.map(({ id }) => id),
    variableIds: collections.flatMap(({ variables }) => variables.map(({ id }) => id)),
    styleNodeIds: plan.styles.map((style) => importStyle(target, style, collections))
  }
}

/** A style's layer as `.fig` files have it: found by its style id, and never listed. */
export function styleNodeProps({ kind }: PlannedStyle, fields: NodeChanges): NodeChanges {
  return { ...fields, sharedStyleType: kind, internalOnly: true }
}

export function styleNodeType({ kind }: PlannedStyle): 'TEXT' | 'RECTANGLE' {
  return kind === 'TEXT' ? 'TEXT' : 'RECTANGLE'
}

// --- Without an editor ---

/** Changes a graph itself. `changed` collects the variables whose values do. */
function graphTarget(graph: SceneGraph, changed: Set<string>): TokenImportTarget {
  return {
    graph,
    add: {
      collection: (name) => graph.createCollection(name),
      mode: (collectionId, name) => graph.createMode(collectionId, name),
      variable: ({ name, type }, collectionId) => graph.createVariable(name, type, collectionId),
      style(style, fields) {
        const props = styleNodeProps(style, fields)
        const node = graph.createNode(styleNodeType(style), stylesPageId(graph), props)
        const source = { ...node.source, id: `style:${randomHex(12)}` }
        graph.setNodeFieldsRaw(node.id, { source })
        return node
      }
    },
    change: {
      modeAttribute(collectionId, name) {
        const collection = graph.variableCollections.get(collectionId)
        if (collection) collection.modeAttribute = name
      },
      mode(collectionId, modeId, { name, condition, isDefault }) {
        if (name !== undefined) graph.renameMode(collectionId, modeId, name)
        if (isDefault) graph.setDefaultMode(collectionId, modeId)
        const modes = graph.variableCollections.get(collectionId)?.modes
        const mode = modes?.find((candidate) => candidate.modeId === modeId)
        if (mode && condition !== undefined) mode.condition = condition
      },
      value(variableId, modeId, value) {
        const variable = graph.variables.get(variableId)
        if (!variable) return
        variable.valuesByMode[modeId] = structuredClone(value)
        changed.add(variableId)
      },
      tokenFields(variableId, fields) {
        const variable = graph.variables.get(variableId)
        if (!variable) return
        for (const [field, value] of Object.entries<unknown>(fields)) {
          if (value === undefined) Reflect.deleteProperty(variable, field)
          else Reflect.set(variable, field, structuredClone(value))
        }
      },
      node: (nodeId, changes) => graph.updateNode(nodeId, changes),
      binding: (nodeId, field, variableId) => graph.bindVariable(nodeId, field, variableId)
    }
  }
}

/**
 * Imports into a graph no editor has open, as scripts, tools, and the CLI do. Layers that follow
 * a variable whose value changed are laid out again.
 */
export function importTokensIntoGraph(graph: SceneGraph, plan: TokenImportPlan): TokenImportResult {
  const variables = new Set<string>()
  const result = applyTokenImport(graphTarget(graph, variables), plan)
  if (variables.size > 0) reconcileVariableLayouts(graph, { variables })
  return result
}
