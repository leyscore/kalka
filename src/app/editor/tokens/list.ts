import { compact, groupBy, partition } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import {
  collectionVariables,
  defaultModeCondition,
  modeAttribute,
  tokenNumberToCSS,
  variableCSSNames,
  variableUnit
} from '@kalka/dom-css/export'
import {
  isUnsupportedVariableValue,
  type Color,
  type SceneGraph,
  type Variable,
  type VariableCollection,
  type VariableValue
} from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'
import { fuzzyFilter } from '@kalka/vue'

import { splitTokenName } from '@/app/editor/tokens/groups'
import { aliasTarget, colorValue } from '@/app/editor/tokens/values'

/** What a token is worth in one mode, as the list draws it. */
export interface TokenModeValue {
  modeId: string
  /** The value as the stylesheet writes it, or the name of the variable it points at. */
  css: string
  /** The color to draw beside it, an alias's looked up in this mode. */
  color?: Color
  /** Name of the variable the value points at, when the document has it. */
  alias?: string
  /** CSS written in place of a number: `clamp(1rem, 4vw, 2rem)`. */
  expression?: string
}

export interface TokenRow {
  /** A copy, since the document edits a variable in place. */
  variable: Variable
  /** The name without its group. */
  label: string
  /** The custom property's name, without `--`. */
  cssName: string
  values: TokenModeValue[]
}

export interface TokenGroup {
  /** Empty for the tokens outside any group. */
  path: string
  rows: TokenRow[]
}

function literalCSS(variable: Variable, value: VariableValue | undefined): string {
  if (value === undefined) return ''
  if (isUnsupportedVariableValue(value)) return `${value.function}(…)`
  if (typeof value === 'number') return tokenNumberToCSS(value, variableUnit(variable))
  if (typeof value !== 'object') return String(value)
  const color = colorValue(value)
  return color ? colorToHex(color) : ''
}

/** The document edits colors in place, which a row that kept the original would not notice. */
const copyOf = (color: Color | undefined) => color && { ...color }

function readValue(graph: SceneGraph, variable: Variable, modeId: string): TokenModeValue {
  const value = variable.valuesByMode[modeId]
  const expression = variable.expressions?.[modeId]?.css
  const targetId = aliasTarget(value)
  if (targetId === undefined)
    return {
      modeId,
      css: literalCSS(variable, value),
      color: copyOf(colorValue(value)),
      expression
    }
  const alias = graph.variables.get(targetId)?.name
  // Looked up in the column's mode, so Dark shows what the alias gives in Dark.
  const color = copyOf(colorValue(graph.resolveVariable(targetId, modeId)))
  return { modeId, css: alias ?? targetId, alias, color, expression }
}

/**
 * The rows of a collection under their groups. The tokens outside any group come first, as in
 * Figma, or they would read as part of the group above them. CSS names are told apart across
 * the whole document, as the stylesheet does.
 */
export function tokenGroups(
  graph: SceneGraph,
  { modes }: VariableCollection,
  variables: readonly Variable[]
): TokenGroup[] {
  const cssNames = variableCSSNames(collectionVariables(graph))
  const byPath = groupBy(variables, ({ name }) => splitTokenName(name).path)
  const groups = Object.entries(byPath).map(([path, members]) => ({
    path,
    rows: members.map((variable) => ({
      variable: structuredClone(variable),
      label: splitTokenName(variable.name).label,
      cssName: cssNames.get(variable.id) ?? variable.id,
      values: modes.map(({ modeId }) => readValue(graph, variable, modeId))
    }))
  }))
  return partition(groups, ({ path }) => path === '').flat()
}

/**
 * The new groups with each row that reads as it did before swapped for that earlier object, so an
 * edit to one token redraws its row and not the whole list.
 */
export function keepUnchangedRows(
  groups: readonly TokenGroup[],
  before: readonly TokenGroup[] = []
): TokenGroup[] {
  const drawn = new Map(before.flatMap(({ rows }) => rows.map((row) => [row.variable.id, row])))
  return groups.map(({ path, rows }) => ({
    path,
    rows: rows.map((row) => {
      const earlier = drawn.get(row.variable.id)
      return earlier && isEqual(earlier, row) ? earlier : row
    })
  }))
}

/**
 * Ids of the rows a search finds by name, `--css-name`, description or value, as loosely as the
 * command palette matches. Null when nothing is searched for.
 */
export function searchTokenIds(rows: readonly TokenRow[], query: string): Set<string> | null {
  if (query.trim() === '') return null
  const texts = rows.map(({ variable, cssName, values }) => ({
    id: variable.id,
    name: variable.name,
    css: `--${cssName}`,
    description: variable.description,
    values: values.flatMap(({ css, alias, expression }) => compact([css, alias, expression]))
  }))
  const found = fuzzyFilter(texts, ['name', 'css', 'description', 'values'], query)
  return new Set(found.map(({ id }) => id))
}

/**
 * The collection's order once a row was dropped at `index` among the `visible` ones. The rows a
 * filter hides stay where they are: only the places of the visible ones are dealt out again.
 */
export function reorderedVariableIds(
  order: readonly string[],
  visible: readonly string[],
  movedId: string,
  index: number
): string[] {
  const rest = visible.filter((id) => id !== movedId)
  const dealt = [...rest.slice(0, index), movedId, ...rest.slice(index)].values()
  const places = new Set(visible)
  return order.map((id) => (places.has(id) ? (dealt.next().value ?? id) : id))
}

function modeOf({ modes }: VariableCollection, modeId: string) {
  return modes.find((mode) => mode.modeId === modeId)
}

/** The selector a mode without a condition is written under; the default mode has none. */
export function manualModeSelector(
  collection: VariableCollection,
  modeId: string
): string | undefined {
  const mode = modeId === collection.defaultModeId ? undefined : modeOf(collection, modeId)
  return mode && defaultModeCondition(collection, mode)
}

/** The attribute that turns such a mode on, as it is typed in HTML: `data-theme="dark"`. */
export function modeAttributeText(collection: VariableCollection, modeId: string): string {
  const mode = modeOf(collection, modeId)
  if (!mode) return ''
  const attribute = modeAttribute(collection, mode)
  return `${attribute.name}="${attribute.value}"`
}
