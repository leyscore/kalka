import { uniq } from 'es-toolkit/array'

import {
  isLibraryCollection,
  type SceneGraph,
  type Variable,
  type VariableCollection,
  type VariableType,
  type VariableValue
} from '@kalka/scene-graph'

import {
  decodeVariableToken,
  referencePath,
  type DecodedValue,
  type DecodedVariable,
  type DecodeFailure
} from './decode'
import { tokenKey, type ReadToken } from './document'
import { pathName } from './paths'
import { planStyles, type PlannedStyle } from './plan-styles'
import type { DesignTokenBundle, ReadCollection, ReadMode } from './read'

// --- What to import where ---

/** Somewhere new, or what the document has under the id that `Id` names. */
type Destination<Id extends string> =
  | { kind: 'new'; name: string }
  | ({ kind: 'existing' } & Record<Id, string>)
interface Skip {
  kind: 'skip'
}

export type CollectionTarget = Destination<'collectionId'> | Skip
/** Where a mode's values go, in the collection its own goes to. */
export type ModeTarget = Destination<'modeId'> | Skip

export interface CollectionImportChoice {
  target: CollectionTarget
  /** One for each mode, in the bundle's order. */
  modes: ModeTarget[]
}

export interface TokenImportOptions {
  /** One for each collection, in the bundle's order. */
  collections: CollectionImportChoice[]
  /** Whether tokens no variable is named after are added, beside those that update one. */
  addMissing: boolean
  /** Whether typography and shadow tokens become styles. */
  styles: boolean
}

// --- What an import will do ---

export type ImportSkipReason =
  | DecodeFailure
  | 'type-mismatch'
  | 'missing-alias'
  | 'not-added'
  | 'mixed-types'

/** A token, or a value it has in one mode, that is left out. */
export interface ImportSkip {
  name: string
  collection: string | undefined
  reason: ImportSkipReason
}

/** The variable to follow: one the document has, or one planned, by its place in the plan. */
export type AliasTarget =
  | { kind: 'variable'; variableId: string }
  | { kind: 'planned'; collection: number; variable: number }

export type PlannedValue =
  | Extract<DecodedValue, { kind: 'literal' }>
  | { kind: 'alias'; target: AliasTarget }

/** What a variable has beside its name, type, and values. */
export type VariableTraits = Pick<
  DecodedVariable,
  'unit' | 'scopes' | 'codeSyntax' | 'hiddenFromPublishing' | 'description'
>

export interface PlannedVariable extends VariableTraits {
  name: string
  type: VariableType
  /** The variable to update; null to add one. */
  existingId: string | null
  /** By mode; undefined where the variable keeps the value it has. */
  values: Array<PlannedValue | undefined>
  expressions: Array<string | undefined>
}

/** A mode that was read, on its way to one in the document. */
export type PlannedMode = Omit<ReadMode, 'tokens'> & { target: Destination<'modeId'> }

export interface PlannedCollection extends Omit<ReadCollection, 'modes'> {
  target: Destination<'collectionId'>
  modes: PlannedMode[]
  variables: PlannedVariable[]
}

export interface TokenImportPlan {
  collections: PlannedCollection[]
  styles: PlannedStyle[]
  skipped: ImportSkip[]
  counts: { added: number; updated: number; skipped: number }
}

/** What a reference leads to: a token of the bundle, or a value the document has. */
export type ResolvedReference =
  | { kind: 'token'; token: ReadToken }
  | { kind: 'value'; value: VariableValue }

/** Everything goes where the document has the same name for it, or else somewhere new. */
export function defaultTokenImportOptions(
  graph: SceneGraph,
  bundle: DesignTokenBundle
): TokenImportOptions {
  // A library's collections belong to it, so tokens of the same name make one of the file's.
  const free = new Set(
    [...graph.variableCollections.values()].filter((collection) => !isLibraryCollection(collection))
  )
  const collections = bundle.collections.map(({ name, modes }): CollectionImportChoice => {
    const match = [...free].find((collection) => collection.name === name)
    if (match) free.delete(match)
    return {
      target: match ? { kind: 'existing', collectionId: match.id } : { kind: 'new', name },
      modes: modes.map((mode): ModeTarget => {
        const same = match?.modes.find((candidate) => candidate.name === mode.name)
        if (same) return { kind: 'existing', modeId: same.modeId }
        return { kind: 'new', name: mode.name }
      })
    }
  })
  return { collections, addMissing: true, styles: true }
}

// --- Planning ---

/** `create` called once, when its value is first needed. */
function lazy<T extends object>(create: () => T): () => T {
  let value: T | undefined
  return () => (value ??= create())
}

/** Items by a key, the first with each key winning. */
function firstBy<T>(items: Iterable<T>, keyOf: (item: T) => string): Map<string, T> {
  const first = new Map<string, T>()
  for (const item of items) {
    const key = keyOf(item)
    if (!first.has(key)) first.set(key, item)
  }
  return first
}

/** A planned variable, and what each of its modes' tokens says. */
interface PlannedRow {
  variable: PlannedVariable
  decoded: Array<DecodedVariable | undefined>
}

/** A collection being planned, beside what it is planned from. */
interface CollectionPlan {
  planned: PlannedCollection
  existing: VariableCollection | undefined
  rows: PlannedRow[]
  /** The place of each variable, by the path references find its tokens at. */
  places: Map<string, number>
}

const isRead = (entry: DecodedVariable | DecodeFailure | undefined) =>
  typeof entry === 'object' ? entry : undefined

/** How many references in a row are followed, in case they lead back to each other. */
const MAX_REFERENCES = 17

/**
 * Plans in two passes: which variables there will be, then their values, since an alias can
 * point at a variable planned after its own. Design systems refer to thousands of variables, so
 * everything looked up by name is indexed.
 */
class TokenImportPlanner {
  readonly skipped: ImportSkip[] = []
  private readonly plans: CollectionPlan[] = []

  /** The document's variables, all of those with each name. */
  private readonly documentVariables = lazy(() => {
    const byName = new Map<string, Variable[]>()
    for (const variable of this.graph.variables.values()) {
      const namesakes = byName.get(variable.name)
      if (namesakes) namesakes.push(variable)
      else byName.set(variable.name, [variable])
    }
    return byName
  })
  /** The place of each collection and of its variables, by name. */
  private readonly plannedNames = lazy(() => {
    const entries = this.plans.map(({ planned }, collection) => ({
      name: planned.name,
      collection,
      variables: new Map(planned.variables.map((variable, index) => [variable.name, index]))
    }))
    return firstBy(entries, ({ name }) => name)
  })
  /** The tokens a style's references read: those of default modes, then composites. */
  private readonly defaultTokens = lazy(() => {
    const defaults = this.bundle.collections.flatMap(
      ({ modes }) => (modes.find(({ isDefault }) => isDefault) ?? modes.at(0))?.tokens ?? []
    )
    return firstBy([...defaults, ...this.bundle.composites], tokenKey)
  })

  constructor(
    private readonly graph: SceneGraph,
    private readonly bundle: DesignTokenBundle
  ) {}

  get collections(): PlannedCollection[] {
    return this.plans.map(({ planned }) => planned)
  }

  planVariables({ collections, addMissing }: TokenImportOptions): void {
    const chosen = this.bundle.collections.map((collection, index) => {
      const choice = collections.at(index)
      const modes = choice ? this.addCollection(collection, choice) : []
      return { collection, modes, plan: this.plans.at(-1) }
    })
    for (const { collection, modes, plan } of chosen) {
      if (plan && modes.length > 0) this.addVariables(plan, collection.name, modes, addMissing)
    }
    for (const [index, { planned, rows }] of this.plans.entries()) {
      for (const row of rows) this.setValues(index, planned.name, row)
    }
  }

  /** Plans a collection without its variables; returns the modes chosen from it, if any. */
  private addCollection(collection: ReadCollection, choice: CollectionImportChoice): ReadMode[] {
    const { target } = choice
    if (target.kind === 'skip') return []
    const chosen: ReadMode[] = []
    const modes = collection.modes.flatMap((mode, index): PlannedMode[] => {
      const { name, isDefault, condition } = mode
      const place = choice.modes.at(index) ?? { kind: 'new', name }
      if (place.kind === 'skip') return []
      chosen.push(mode)
      return [{ name, target: place, isDefault, condition }]
    })
    if (chosen.length === 0) return []
    const { name, modeAttribute } = collection
    this.plans.push({
      planned: { name, target, modes, modeAttribute, variables: [] },
      existing:
        target.kind === 'existing'
          ? this.graph.variableCollections.get(target.collectionId)
          : undefined,
      rows: [],
      places: new Map()
    })
    return chosen
  }

  /** Plans a variable for each name in the chosen modes, unless its tokens cannot be one. */
  private addVariables(
    plan: CollectionPlan,
    collection: string,
    modes: readonly ReadMode[],
    addMissing: boolean
  ): void {
    const byMode = modes.map(({ tokens }) => new Map(tokens.map((token) => [token.name, token])))
    const existing = firstBy(
      plan.existing?.variableIds.flatMap((id) => this.graph.variables.get(id) ?? []) ?? [],
      ({ name }) => name
    )
    for (const name of uniq(byMode.flatMap((tokens) => [...tokens.keys()]))) {
      const tokens = byMode.map((named) => named.get(name))
      const row = plannedRow(name, tokens, existing.get(name), addMissing)
      if (typeof row === 'string') {
        this.skipped.push({ name, collection, reason: row })
        continue
      }
      const place = plan.rows.push(row) - 1
      plan.planned.variables.push(row.variable)
      for (const token of tokens) if (token) plan.places.set(tokenKey(token), place)
    }
  }

  private setValues(collection: number, name: string, { variable, decoded }: PlannedRow): void {
    // Tokens that are only references say no type, so the first they lead to decides it.
    let isTyped = variable.existingId !== null || decoded.some((entry) => entry?.type)
    variable.values = decoded.map((entry): PlannedValue | undefined => {
      if (!entry) return undefined
      const skip = (reason: ImportSkipReason) => {
        this.skipped.push({ name: variable.name, collection: name, reason })
        return undefined
      }
      const { value } = entry
      if (value.kind === 'literal') {
        return entry.type === variable.type ? value : skip('mixed-types')
      }
      const target = this.aliasTarget(collection, value)
      const type = target && this.typeOf(target)
      if (!type) return skip('missing-alias')
      if (!isTyped) variable.type = type
      isTyped = true
      return type === variable.type ? { kind: 'alias', target } : skip('mixed-types')
    })
  }

  /**
   * The variable an alias in a collection points at. Figma names it and its collection outright.
   * A path is looked for in the same collection, then the others, then in the document.
   */
  aliasTarget(
    from: number,
    { path, collection, name }: Extract<DecodedValue, { kind: 'alias' }>
  ): AliasTarget | undefined {
    if (collection && name) return this.namedTarget(collection, name)
    const key = path.join('.')
    for (const index of uniq([from, ...this.plans.keys()])) {
      const variable = this.plans.at(index)?.places.get(key)
      if (variable !== undefined) return { kind: 'planned', collection: index, variable }
    }
    const variableId = this.variableNamed(path)?.id
    return variableId === undefined ? undefined : { kind: 'variable', variableId }
  }

  /**
   * A variable by its collection's name and its own. One that is not there, say because its
   * collection was left out, is missing even when another collection has the same path.
   */
  private namedTarget(collectionName: string, name: string): AliasTarget | undefined {
    const planned = this.plannedNames().get(collectionName)
    const variable = planned?.variables.get(name)
    if (planned && variable !== undefined) {
      return { kind: 'planned', collection: planned.collection, variable }
    }
    const { variableCollections } = this.graph
    const existing = this.documentVariables()
      .get(name)
      ?.find(({ collectionId }) => variableCollections.get(collectionId)?.name === collectionName)
    return existing && { kind: 'variable', variableId: existing.id }
  }

  private variableNamed(path: readonly string[]): Variable | undefined {
    return this.documentVariables().get(pathName(path))?.at(0)
  }

  private typeOf(target: AliasTarget): VariableType | undefined {
    if (target.kind === 'variable') return this.graph.variables.get(target.variableId)?.type
    return this.plans.at(target.collection)?.planned.variables.at(target.variable)?.type
  }

  /** What a reference leads to in default modes, for what a style can only hold itself. */
  resolve(path: readonly string[]): ResolvedReference | undefined {
    let at: readonly string[] = path
    for (let followed = 0; followed < MAX_REFERENCES; followed++) {
      const token = this.defaultTokens().get(at.join('.'))
      if (!token) {
        const variable = this.variableNamed(at)
        const value = variable && this.graph.resolveVariable(variable.id)
        return value === undefined ? undefined : { kind: 'value', value }
      }
      const next = referencePath(token.value)
      if (!next) return { kind: 'token', token }
      at = next
    }
    return undefined
  }
}

/**
 * The fields a token gives its variable. Kalka's tokens say all there is to one; others leave
 * what they do not mention as `existing` has it.
 */
function plannedTraits(token: DecodedVariable, existing: Variable | undefined): VariableTraits {
  const kept = token.own ? undefined : existing
  // Every trait is named, as one that is undefined clears the variable's.
  const traits = ['unit', 'scopes', 'codeSyntax', 'hiddenFromPublishing'] as const
  const said = traits.map((trait) => [trait, token[trait] ?? kept?.[trait]])
  return { ...Object.fromEntries(said), description: token.description }
}

/**
 * The variable a name's tokens make, one token per mode, or why there is none. It takes its type
 * and fields from the first token to say a type; a variable the document has keeps its type.
 */
function plannedRow(
  name: string,
  tokens: ReadonlyArray<ReadToken | undefined>,
  existing: Variable | undefined,
  addMissing: boolean
): PlannedRow | ImportSkipReason {
  const results = tokens.map((token) => token && decodeVariableToken(token))
  const decoded = results.map(isRead)
  const source = decoded.find((entry) => entry?.type) ?? decoded.find(Boolean)
  if (!source) return results.find((entry) => typeof entry === 'string') ?? 'invalid-value'
  if (!existing && !addMissing) return 'not-added'
  const type = source.type ?? existing?.type ?? 'STRING'
  if (existing && existing.type !== type) return 'type-mismatch'
  const variable = {
    name,
    type,
    existingId: existing?.id ?? null,
    values: [],
    expressions: decoded.map((entry) => entry?.expression),
    ...plannedTraits(source, existing)
  }
  return { variable, decoded }
}

/**
 * What importing a bundle would do, changing nothing: the collections, modes, variables, and
 * styles it would add or update, and what it would leave out and why. A token updates the
 * variable of its name in the collection it goes to; an import deletes nothing.
 */
export function planTokenImport(
  graph: SceneGraph,
  bundle: DesignTokenBundle,
  options: TokenImportOptions
): TokenImportPlan {
  const planner = new TokenImportPlanner(graph, bundle)
  planner.planVariables(options)
  const { styles, skipped: skippedStyles } = options.styles
    ? planStyles(graph, bundle, {
        resolve: (path) => planner.resolve(path),
        alias: (path) => planner.aliasTarget(0, { kind: 'alias', path })
      })
    : { styles: [], skipped: [] }

  const { collections } = planner
  const variables = collections.flatMap((collection) => collection.variables)
  const updated =
    variables.filter(({ existingId }) => existingId !== null).length +
    styles.filter(({ existingNodeId }) => existingNodeId !== null).length
  const added = variables.length + styles.length - updated
  const skipped = [...planner.skipped, ...skippedStyles]
  return { collections, styles, skipped, counts: { added, updated, skipped: skipped.length } }
}
