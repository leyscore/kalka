import { isEqual } from 'es-toolkit/predicate'

import { copyEffects, copyFills, copyStrokes } from '../copy'
import type { SceneGraph } from '../index'
import { hasInstanceOverride } from '../instances'
import type { Color } from '../primitives'
import type { Fill, SceneNode, Stroke, VariableValue } from '../types'
import type { VariableModeFallback } from '../variables'
import { NUMERIC_FIELDS, isNumericVariableBindingField, parseEffectBindingField } from './fields'
export {
  EFFECT_BINDING_PROPERTIES,
  effectBindingField,
  isNumericVariableBindingField,
  parseEffectBindingField,
  type EffectBindingProperty
} from './fields'

/** New declarations belong to the outermost occurrence, bounded by a component definition. */
export function variableBindingOwner(graph: SceneGraph, node: SceneNode): SceneNode {
  let owner = node
  let current: SceneNode | undefined = node
  while (current) {
    if (current.type === 'COMPONENT' || current.type === 'COMPONENT_SET') break
    if (current.type === 'INSTANCE') owner = current
    current = current.parentId ? graph.getNode(current.parentId) : undefined
  }
  return owner
}

export function assignVariableBindingUnits(
  graph: SceneGraph,
  node: Readonly<SceneNode>,
  field: string
): void {
  if (!isNumericVariableBindingField(field)) return
  const owner = variableBindingOwner(graph, node)
  graph.setNodeFieldsRaw(node.id, {
    variableBindingScales: {
      ...node.variableBindingScales,
      [field]: owner.variableAssignmentScales[field] ?? 1
    }
  })
}

/**
 * The values a node's numeric bindings resolve to in its mode, in scene units, for the fields
 * whose stored value differs. A width or height an instance overrides keeps its own value.
 */
export function resolvedNumericBindings(
  graph: SceneGraph,
  node: SceneNode,
  fallback: VariableModeFallback = 'active'
): Partial<SceneNode> {
  const updates: Partial<SceneNode> = {}
  for (const [field, variableId] of Object.entries(node.boundVariables)) {
    if (!NUMERIC_FIELDS.has(field)) continue
    if ((field === 'width' || field === 'height') && hasInstanceOverride(graph, node.id, field))
      continue
    const value = graph.resolveNumberVariableForNode(node.id, variableId, fallback)
    if (value === undefined || !Number.isFinite(value)) continue
    const scale = node.variableBindingScales[field] ?? 1
    const effective = value * scale
    if (!Number.isFinite(effective)) continue
    const next = field === 'opacity' ? Math.max(0, Math.min(1, effective)) : effective
    if (node[field as keyof SceneNode] !== next) Object.assign(updates, { [field]: next })
  }
  return updates
}

/**
 * The text a variable bound to text content shows: a string as it is, and a number or boolean
 * as Figma writes it, since Figma lets either be text content.
 */
export function variableText(value: VariableValue | undefined): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return String(value)
  if (typeof value === 'number' && Number.isFinite(value)) return numberText(value)
  return undefined
}

/** Text Figma reads as false besides the empty string, ignoring case and surrounding spaces. */
const FALSE_WORDS = new Set(['false', 'no', 'off'])

/**
 * Whether Figma reads a value as true, as a visibility binding does: a number other than 0, and
 * text other than "", "false", "no" or "off".
 */
export function variableTruthy(value: VariableValue | undefined): boolean | undefined {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') return value !== '' && !FALSE_WORDS.has(value.trim().toLowerCase())
  return undefined
}

const INT32_MIN = -2_147_483_648
const INT32_MAX = 2_147_483_647

/** How near a whole number a value must be for Figma to write it as one. */
const WHOLE_NUMBER_TOLERANCE = 1e-6

/**
 * A number as Figma desktop 126 writes it as text: one within a millionth of a whole number as
 * that integer, clamped to 32 bits, and anything else with two decimals, its sign kept and an
 * exact tie rounded to even, as C's `%.2f` does (0.125 is "0.12", 0.999 is "1.00", -0.004 is
 * "-0.00").
 */
function numberText(value: number): string {
  const whole = Math.round(value)
  if (Math.abs(value - whole) < WHOLE_NUMBER_TOLERANCE)
    return String(Math.min(INT32_MAX, Math.max(INT32_MIN, whole)) || 0)
  const scaled = Math.abs(value) * 100
  const floor = Math.floor(scaled)
  const tie = scaled - floor === 0.5
  const cents = tie ? floor + (floor % 2) : Math.round(scaled)
  const sign = value < 0 ? '-' : ''
  return `${sign}${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

/**
 * The text and visibility a node's string and boolean bindings resolve to in its mode, for the
 * fields whose stored value differs. Text or visibility an instance overrides, which typing in a
 * layer or toggling its eye records, keeps its own value, as an overridden width or height does.
 * A bound font family follows its variable too; whoever resolves it loads the new family's
 * faces, which the editor does after a variable or mode change.
 */
export function resolvedValueBindings(
  graph: SceneGraph,
  node: SceneNode,
  fallback: VariableModeFallback = 'active'
): Partial<SceneNode> {
  const updates: Partial<SceneNode> = {}
  const resolve = (field: 'text' | 'visible' | 'fontFamily') => {
    const variableId = node.boundVariables[field]
    if (!variableId || hasInstanceOverride(graph, node.id, field)) return undefined
    return graph.resolveVariableForNode(node.id, variableId, fallback)
  }
  const text = node.type === 'TEXT' ? variableText(resolve('text')) : undefined
  if (text !== undefined && text !== node.text) updates.text = text
  const family = node.type === 'TEXT' ? resolve('fontFamily') : undefined
  if (typeof family === 'string' && family.trim() && family !== node.fontFamily)
    updates.fontFamily = family
  // Figma binds visibility to text too, and shows the layer when the text reads as true.
  const visible = variableTruthy(resolve('visible'))
  if (visible !== undefined && visible !== node.visible) updates.visible = visible
  return updates
}

/**
 * A bound paint takes its whole color from the variable, alpha included, the way Figma stores
 * it: the variable's RGB at full alpha, and its alpha as the paint's opacity.
 */
function applyBoundColor(paint: Fill | Stroke, color: Color): void {
  paint.color = { ...color, a: 1 }
  paint.opacity = color.a
}

/** The fills and strokes a node's color bindings resolve to in its mode, when it has any. */
export function resolvedPaintBindings(
  graph: SceneGraph,
  node: SceneNode,
  fallback: VariableModeFallback = 'active'
): Pick<Partial<SceneNode>, 'fills' | 'strokes'> {
  // Most nodes bind nothing, so no copy is made until a paint binding is actually found.
  const changes: Pick<Partial<SceneNode>, 'fills' | 'strokes'> = {}
  for (const field in node.boundVariables) {
    if (!field.endsWith('/color')) continue
    const match = /^(fills|strokes)\/(\d+)\/color$/.exec(field)
    if (!match) continue
    const color = graph.resolveColorVariableForNode(node.id, node.boundVariables[field], fallback)
    const index = Number(match[2])
    if (!color) continue
    if (match[1] === 'fills') {
      if (!node.fills[index]) continue
      changes.fills ??= copyFills(node.fills)
      applyBoundColor(changes.fills[index], color)
    } else {
      if (!node.strokes[index]) continue
      changes.strokes ??= copyStrokes(node.strokes)
      applyBoundColor(changes.strokes[index], color)
    }
  }
  return changes
}

/**
 * The effects a node's effect bindings resolve to in its mode, when it has any: a colour variable
 * gives a shadow its whole colour, alpha included, and a number its blur, spread or offset, as
 * Figma's bound effects do.
 */
export function resolvedEffectBindings(
  graph: SceneGraph,
  node: SceneNode,
  fallback: VariableModeFallback = 'active'
): Pick<Partial<SceneNode>, 'effects'> {
  let effects: SceneNode['effects'] | undefined
  for (const field in node.boundVariables) {
    if (!field.startsWith('effects/')) continue
    const binding = parseEffectBindingField(field)
    if (!binding || !node.effects[binding.index]) continue
    const variableId = node.boundVariables[field]
    if (binding.property === 'color') {
      const color = graph.resolveColorVariableForNode(node.id, variableId, fallback)
      if (!color) continue
      effects ??= copyEffects(node.effects)
      effects[binding.index].color = { ...color }
      continue
    }
    const value = graph.resolveNumberVariableForNode(node.id, variableId, fallback)
    if (value === undefined || !Number.isFinite(value)) continue
    effects ??= copyEffects(node.effects)
    const effect = effects[binding.index]
    if (binding.property === 'radius') effect.radius = Math.max(0, value)
    else if (binding.property === 'spread') effect.spread = value
    else if (binding.property === 'offsetX') effect.offset = { ...effect.offset, x: value }
    else effect.offset = { ...effect.offset, y: value }
  }
  return effects ? { effects } : {}
}

/**
 * The layers a reconcile looks at: those bound to these variables, directly or through a variable
 * aliasing them, or the layers in these subtrees. Without a scope, every layer.
 */
export type BindingScope = { variables: Iterable<string> } | { subtrees: Iterable<string> }

/** These variables and every variable that aliases one of them, at any depth and in any mode. */
export function variablesResolvingThrough(graph: SceneGraph, ids: Iterable<string>): Set<string> {
  const found = new Set(ids)
  let grew = true
  while (grew) {
    grew = false
    for (const variable of graph.variables.values()) {
      if (found.has(variable.id)) continue
      const aliases = Object.values(variable.valuesByMode).some(
        (value) => typeof value === 'object' && 'aliasId' in value && found.has(value.aliasId)
      )
      if (aliases) {
        found.add(variable.id)
        grew = true
      }
    }
  }
  return found
}

function subtreeNodes(graph: SceneGraph, roots: Iterable<string>): SceneNode[] {
  const nodes: SceneNode[] = []
  const pending = [...roots]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const node = graph.getNode(id)
    if (!node) continue
    nodes.push(node)
    pending.push(...node.childIds)
  }
  return nodes
}

/**
 * The layers a change to these variables reaches: those binding one of them, or a variable that
 * aliases one, on the layer itself or on its characters.
 */
export function layersUsingVariables(graph: SceneGraph, ids: Iterable<string>): SceneNode[] {
  const variables = variablesResolvingThrough(graph, ids)
  return graph
    .nodesSetting('boundVariables')
    .filter((node) => Object.values(node.boundVariables).some((id) => variables.has(id)))
}

function scopedNodes(graph: SceneGraph, scope: BindingScope | undefined): Iterable<SceneNode> {
  if (!scope) return graph.getAllNodes()
  if ('subtrees' in scope) return subtreeNodes(graph, scope.subtrees)
  return layersUsingVariables(graph, scope.variables)
}

/** The styles a layer uses, kept as they are by a write that does not edit it. */
function appliedStyles(node: SceneNode): Partial<SceneNode> {
  const styles: Partial<SceneNode> = {}
  if (node.fillStyleId) styles.fillStyleId = node.fillStyleId
  if (node.strokeStyleId) styles.strokeStyleId = node.strokeStyleId
  if (node.effectStyleId) styles.effectStyleId = node.effectStyleId
  if (node.textStyleId) styles.textStyleId = node.textStyleId
  if (node.gridStyleId) styles.gridStyleId = node.gridStyleId
  return styles
}

/**
 * Resolve live numeric, text, and visibility bindings, numbers in scene units, without authoring
 * instance overrides. A scope limits it to the layers a change can reach, so layers whose saved
 * values differ from their bindings elsewhere in the document are left as saved.
 */
export function reconcileVariableBindings(graph: SceneGraph, scope?: BindingScope): string[] {
  const changed: string[] = []
  for (const node of scopedNodes(graph, scope)) {
    const updates: Partial<SceneNode> = {
      ...resolvedNumericBindings(graph, node),
      ...resolvedValueBindings(graph, node)
    }
    // Paints keep the color their binding resolved to, so a renderer drawing from the layer's own
    // fills (the DOM canvas, exports) follows the variable; unchanged paints are left alone.
    const paints = resolvedPaintBindings(graph, node)
    if (paints.fills && !isEqual(paints.fills, node.fills)) updates.fills = paints.fills
    if (paints.strokes && !isEqual(paints.strokes, node.strokes)) updates.strokes = paints.strokes
    const { effects } = resolvedEffectBindings(graph, node)
    if (effects && !isEqual(effects, node.effects)) updates.effects = effects
    if (Object.keys(updates).length === 0) continue
    // What a binding resolves to is not an edit of the layer, so a style it uses stays applied.
    graph.updateNode(node.id, { ...updates, ...appliedStyles(node) })
    changed.push(node.id)
  }
  return changed
}

/** A layer list whose items carry their own bindings, keyed by position such as `fills/1/color`. */
export type BoundLayerList = 'fills' | 'strokes' | 'effects'

/**
 * `boundVariables` once the `list` items are rebuilt from `sources`, where `sources[i]` is the
 * position the new item `i` had before, or null for an added item. A binding moves with its item
 * and goes with a removed one, as Figma keeps a binding on its paint or effect.
 */
export function listBindingsAfterEdit(
  boundVariables: Readonly<Record<string, string>>,
  list: BoundLayerList,
  sources: readonly (number | null)[]
): Record<string, string> {
  const prefix = `${list}/`
  const moved: Record<string, string> = {}
  for (const [field, variableId] of Object.entries(boundVariables)) {
    if (!field.startsWith(prefix)) {
      moved[field] = variableId
      continue
    }
    const [index, ...property] = field.slice(prefix.length).split('/')
    const next = sources.indexOf(Number(index))
    if (next !== -1 && property.length > 0)
      moved[`${prefix}${next}/${property.join('/')}`] = variableId
  }
  return moved
}
