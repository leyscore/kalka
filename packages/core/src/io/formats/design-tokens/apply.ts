import { pick, pickBy } from 'es-toolkit/object'
import { isEmptyObject, isEqual } from 'es-toolkit/predicate'

import {
  findInstanceAncestor,
  type SceneGraph,
  type SceneNode,
  type TokenExpression,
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
  TokenImportPlan
} from './plan'
import type { PlannedStyle } from './plan-styles'
import { TEXT_STYLE_FIELDS } from './styles'

/** What an import sets on a variable apart from its values; undefined clears a field. */
export type ImportedTokenFields = Pick<
  PlannedVariable,
  'unit' | 'scopes' | 'codeSyntax' | 'hiddenFromPublishing' | 'description'
> & {
  /** By mode id. */
  expressions?: Record<string, TokenExpression>
}

/**
 * How an import changes a document: through the editor, which can undo it, or directly. None of
 * the changes deletes anything.
 */
export interface TokenImportTarget {
  graph: SceneGraph
  addCollection(name: string): VariableCollection
  addMode(collectionId: string, name: string): string | undefined
  renameMode(collectionId: string, modeId: string, name: string): void
  setDefaultMode(collectionId: string, modeId: string): void
  setModeCondition(collectionId: string, modeId: string, condition: string): void
  setModeAttribute(collectionId: string, name: string): void
  addVariable(planned: PlannedVariable, collectionId: string): Variable
  setValue(variableId: string, modeId: string, value: VariableValue): void
  setTokenFields(variableId: string, fields: ImportedTokenFields): void
  addStyle(style: PlannedStyle, fields: Partial<SceneNode>): SceneNode
  updateNode(nodeId: string, changes: Partial<SceneNode>): void
  bindVariable(nodeId: string, field: string, variableId: string): void
}

export interface TokenImportResult {
  collectionIds: string[]
  variableIds: string[]
  styleNodeIds: string[]
}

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
    if (!spare) return target.addMode(id, name) ?? ''
    const taken = spare
    spare = undefined
    target.renameMode(id, taken, name)
    return taken
  })
  for (const [index, { condition }] of modes.entries()) {
    if (condition) target.setModeCondition(id, modeIds[index], condition)
  }
  if (isNew) {
    const chosen = modes.findIndex(({ isDefault }) => isDefault)
    if (chosen > 0) target.setDefaultMode(id, modeIds[chosen])
    if (modeAttribute) target.setModeAttribute(id, modeAttribute)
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
    const id = place.kind === 'new' ? target.addCollection(place.name).id : place.collectionId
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
        target.addVariable(variable, collection.id)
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
    target.setValue(id, modeId, value)
  }
}

/** The fields of a variable whose values are in place, which its expressions resolve to. */
function tokenFields(
  planned: PlannedVariable,
  { description, valuesByMode }: Variable,
  modeIds: readonly string[]
): ImportedTokenFields {
  const fields: ImportedTokenFields = {
    unit: planned.unit,
    scopes: planned.scopes,
    codeSyntax: planned.codeSyntax,
    hiddenFromPublishing: planned.hiddenFromPublishing ?? false,
    description: planned.description ?? description
  }
  const expressions: Record<string, TokenExpression> = {}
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
      target.setTokenFields(variable.id, tokenFields(source, variable, modeIds))
    }
  }
  return collections
}

// --- Styles ---

/** The field a layer names its style of each kind in. */
const STYLE_REFERENCE = { TEXT: 'textStyleId', EFFECT: 'effectStyleId' } as const

function changesTo(node: SceneNode, fields: Partial<SceneNode>): Partial<SceneNode> {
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
    if (!isEmptyObject(changes)) target.updateNode(user.id, { ...changes, [reference]: styleId })
  }
}

function importStyle(
  target: TokenImportTarget,
  style: PlannedStyle,
  collections: readonly ImportedCollection[]
): string {
  const { kind, name, fields, bindings, existingNodeId } = style
  const existing = existingNodeId ? target.graph.getNode(existingNodeId) : undefined
  const node = existing ?? target.addStyle(style, { ...fields, name })
  const changes = existing ? changesTo(existing, fields) : {}
  const isChanged = !isEmptyObject(changes)
  if (isChanged) target.updateNode(node.id, changes)
  for (const [field, alias] of Object.entries(bindings)) {
    const variableId = aliasedId(alias, collections)
    const isBound = node.boundVariables[field] === variableId
    if (variableId && !isBound) target.bindVariable(node.id, field, variableId)
  }
  if (isChanged) updateStyleUsers(target, kind, node)
  return node.id
}

/**
 * Makes the changes an import plan describes: collections, modes, variables, their values, and
 * then styles, which variables can set fields of. Nothing is deleted.
 */
export function applyTokenImport(
  target: TokenImportTarget,
  plan: TokenImportPlan
): TokenImportResult {
  const collections = importVariables(target, plan)
  return {
    collectionIds: collections.map(({ id }) => id),
    variableIds: collections.flatMap(({ variables }) => variables.map(({ id }) => id)),
    styleNodeIds: plan.styles.map((style) => importStyle(target, style, collections))
  }
}

/** A style's layer as `.fig` files have it: found by its style id, and never listed. */
export function styleNodeProps(
  { kind }: PlannedStyle,
  fields: Partial<SceneNode>
): Partial<SceneNode> {
  return { ...fields, sharedStyleType: kind, internalOnly: true }
}

export function styleNodeType({ kind }: PlannedStyle): 'TEXT' | 'RECTANGLE' {
  return kind === 'TEXT' ? 'TEXT' : 'RECTANGLE'
}

// --- Without an editor ---

/** Changes a graph itself; `changed` collects the variables whose values do. */
class GraphImportTarget implements TokenImportTarget {
  readonly changed = new Set<string>()

  constructor(
    readonly graph: SceneGraph,
    private readonly pageId: string
  ) {}

  addCollection(name: string) {
    return this.graph.createCollection(name)
  }

  addMode(collectionId: string, name: string) {
    return this.graph.createMode(collectionId, name)
  }

  renameMode(collectionId: string, modeId: string, name: string) {
    this.graph.renameMode(collectionId, modeId, name)
  }

  setDefaultMode(collectionId: string, modeId: string) {
    this.graph.setDefaultMode(collectionId, modeId)
  }

  setModeCondition(collectionId: string, modeId: string, condition: string) {
    const modes = this.graph.variableCollections.get(collectionId)?.modes
    const mode = modes?.find((candidate) => candidate.modeId === modeId)
    if (mode) mode.condition = condition
  }

  setModeAttribute(collectionId: string, name: string) {
    const collection = this.graph.variableCollections.get(collectionId)
    if (collection) collection.modeAttribute = name
  }

  addVariable({ name, type }: PlannedVariable, collectionId: string) {
    return this.graph.createVariable(name, type, collectionId)
  }

  setValue(variableId: string, modeId: string, value: VariableValue) {
    const variable = this.graph.variables.get(variableId)
    if (!variable) return
    variable.valuesByMode[modeId] = structuredClone(value)
    this.changed.add(variableId)
  }

  setTokenFields(variableId: string, fields: ImportedTokenFields) {
    const variable = this.graph.variables.get(variableId)
    if (!variable) return
    for (const [field, value] of Object.entries<unknown>(fields)) {
      if (value === undefined) Reflect.deleteProperty(variable, field)
      else Reflect.set(variable, field, structuredClone(value))
    }
  }

  addStyle(style: PlannedStyle, fields: Partial<SceneNode>) {
    const props = styleNodeProps(style, fields)
    const node = this.graph.createNode(styleNodeType(style), this.pageId, props)
    const source = { ...node.source, id: `style:${randomHex(12)}` }
    this.graph.setNodeFieldsRaw(node.id, { source })
    return node
  }

  updateNode(nodeId: string, changes: Partial<SceneNode>) {
    this.graph.updateNode(nodeId, changes)
  }

  bindVariable(nodeId: string, field: string, variableId: string) {
    this.graph.bindVariable(nodeId, field, variableId)
  }
}

/**
 * Imports into a graph no editor has open, as scripts, tools, and the CLI do. Layers that follow
 * a variable whose value changed are laid out again.
 */
export function importTokensIntoGraph(
  graph: SceneGraph,
  pageId: string,
  plan: TokenImportPlan
): TokenImportResult {
  const target = new GraphImportTarget(graph, pageId)
  const result = applyTokenImport(target, plan)
  const { changed: variables } = target
  if (variables.size > 0) reconcileVariableLayouts(graph, { variables })
  return result
}
