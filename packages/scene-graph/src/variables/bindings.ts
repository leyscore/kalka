import { compact } from 'es-toolkit/array'
import { clamp } from 'es-toolkit/math'
import { pick, pickBy } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { copyEffects, copyFills, copyStrokes } from '../copy'
import type { SceneGraph } from '../index'
import { hasInstanceOverride } from '../instances'
import type { Color } from '../primitives'
import { STYLE_LINK_FIELDS } from '../fields/families'
import { isInstance, layersInside } from '../tree'
import type { Effect, Fill, SceneNode, Stroke, VariableValue } from '../types'
import type { VariableModeFallback } from '../variables'
import {
  isNumericVariableBindingField,
  parseEffectBindingField,
  type EffectBindingProperty
} from './fields'
export {
  EFFECT_BINDING_PROPERTIES,
  effectBindingField,
  isNumericVariableBindingField,
  parseEffectBindingField,
  type EffectBindingProperty
} from './fields'

/**
 * The layer that a new binding of `node` belongs to: the outermost instance around it, within the
 * component that all this is in, if any, and else the layer itself.
 */
export function variableBindingOwner(graph: SceneGraph, node: SceneNode): SceneNode {
  let owner = node
  graph.closest(node.id, (layer) => {
    if (isInstance(layer)) owner = layer
    return layer.type === 'COMPONENT' || layer.type === 'COMPONENT_SET'
  })
  return owner
}

/** Calls back with each field that a layer has bound and its variable. */
function eachBinding(
  { boundVariables }: SceneNode,
  callback: (field: string, variableId: string) => void
): void {
  for (const [field, variableId] of Object.entries(boundVariables)) callback(field, variableId)
}

/** A number variable's value for a layer, unless it is no size that can be drawn. */
function boundNumber(
  graph: SceneGraph,
  nodeId: string,
  variableId: string,
  fallback: VariableModeFallback,
  scale = 1
): number | undefined {
  const value = graph.resolveNumberVariableForNode(nodeId, variableId, fallback)
  return Number.isFinite(value) && value !== undefined && Number.isFinite(value * scale)
    ? value * scale
    : undefined
}

/**
 * The numbers that a layer's variables give it in its mode, scaled as the layer was, where they
 * are not what it has. A size that an instance changed for itself no longer follows its variable.
 */
export function resolvedNumericBindings(
  graph: SceneGraph,
  node: SceneNode,
  fallback: VariableModeFallback = 'active'
): Partial<SceneNode> {
  const updates: Partial<SceneNode> = {}
  eachBinding(node, (field, variableId) => {
    if (!isNumericVariableBindingField(field)) return
    const isSize = field === 'width' || field === 'height'
    if (isSize && hasInstanceOverride(graph, node.id, field)) return
    const scale = node.variableBindingScales[field]
    let value = boundNumber(graph, node.id, variableId, fallback, scale)
    if (value === undefined) return
    if (field === 'opacity') value = clamp(value, 0, 1)
    if (value !== Reflect.get(node, field)) Reflect.set(updates, field, value)
  })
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

const PAINT_COLOR = /^(?:fills|strokes)\/(\d+)\/color$/

/** A layer's paints with the colors that its variables give them, if they give any. */
export function resolvedPaintBindings(
  graph: SceneGraph,
  node: SceneNode,
  fallback: VariableModeFallback = 'active'
): Pick<Partial<SceneNode>, 'fills' | 'strokes'> {
  const changes: Pick<Partial<SceneNode>, 'fills' | 'strokes'> = {}
  eachBinding(node, (field, variableId) => {
    const index = PAINT_COLOR.exec(field)?.[1]
    if (index === undefined) return
    const list = field.startsWith('fills') ? 'fills' : 'strokes'
    if (!node[list].at(Number(index))) return
    const color = graph.resolveColorVariableForNode(node.id, variableId, fallback)
    if (!color) return
    if (list === 'fills') changes.fills ??= copyFills(node.fills)
    else changes.strokes ??= copyStrokes(node.strokes)
    const paint = changes[list]?.at(Number(index))
    if (paint) applyBoundColor(paint, color)
  })
  return changes
}

/**
 * A layer's effects with what its variables give them, if they give anything: a color, which has
 * the opacity of the effect too, or a number for its blur, spread or offset.
 */
export function resolvedEffectBindings(
  graph: SceneGraph,
  node: SceneNode,
  fallback: VariableModeFallback = 'active'
): Pick<Partial<SceneNode>, 'effects'> {
  const changes: Pick<Partial<SceneNode>, 'effects'> = {}
  eachBinding(node, (field, variableId) => {
    const target = parseEffectBindingField(field)
    if (!target || !node.effects.at(target.index)) return
    const color =
      target.property === 'color'
        ? graph.resolveColorVariableForNode(node.id, variableId, fallback)
        : undefined
    const value =
      target.property === 'color' ? undefined : boundNumber(graph, node.id, variableId, fallback)
    if (!color && value === undefined) return
    changes.effects ??= copyEffects(node.effects)
    const effect = changes.effects[target.index]
    if (color) effect.color = { ...color }
    if (value !== undefined) setEffectNumber(effect, target.property, value)
  })
  return changes
}

function setEffectNumber(effect: Effect, property: EffectBindingProperty, value: number): void {
  if (property === 'radius') effect.radius = Math.max(0, value)
  else if (property === 'spread') effect.spread = value
  else if (property === 'offsetX') effect.offset.x = value
  else if (property === 'offsetY') effect.offset.y = value
}

/**
 * The layers a reconcile looks at: those bound to these variables, directly or through a variable
 * aliasing them, or the layers in these subtrees. Without a scope, every layer.
 */
export type BindingScope = { variables: Iterable<string> } | { subtrees: Iterable<string> }

/** These variables, and those that stand for one of them in some mode, however indirectly. */
export function variablesResolvingThrough(graph: SceneGraph, ids: Iterable<string>): Set<string> {
  const standIns = new Map<string, string[]>()
  for (const { id, valuesByMode } of graph.variables.values()) {
    for (const value of Object.values(valuesByMode)) {
      if (typeof value !== 'object' || !('aliasId' in value)) continue
      const known = standIns.get(value.aliasId)
      if (known) known.push(id)
      else standIns.set(value.aliasId, [id])
    }
  }
  // A set goes on to what is added to it while it is gone through.
  const found = new Set(ids)
  for (const id of found) for (const standIn of standIns.get(id) ?? []) found.add(standIn)
  return found
}

/** The layers that a change of these variables reaches, through others or not. */
export function layersUsingVariables(graph: SceneGraph, ids: Iterable<string>): SceneNode[] {
  const reaching = variablesResolvingThrough(graph, ids)
  const isReached = ({ boundVariables }: SceneNode) =>
    Object.values(boundVariables).some((id) => reaching.has(id))
  return graph.nodesSetting('boundVariables').filter(isReached)
}

function layersInScope(graph: SceneGraph, scope: BindingScope | undefined): Iterable<SceneNode> {
  if (!scope) return graph.nodesSetting('boundVariables')
  if ('variables' in scope) return layersUsingVariables(graph, scope.variables)
  return compact(Array.from(scope.subtrees, (id) => graph.getNode(id))).flatMap((root) => [
    root,
    ...layersInside(graph, root)
  ])
}

/** The styles that a layer has, for a change to them all the same to leave them on it. */
function appliedStyles(node: SceneNode): Partial<SceneNode> {
  return pickBy(pick(node, STYLE_LINK_FIELDS), Boolean)
}

/**
 * Gives layers the values of their variables, and returns those that change. It is no edit of
 * them, so instances note no change of their own. A `scope` keeps to what an edit can reach, as
 * files hold layers that were saved with other values, which stay until then.
 */
export function reconcileVariableBindings(graph: SceneGraph, scope?: BindingScope): string[] {
  const changed: string[] = []
  for (const node of layersInScope(graph, scope)) {
    const lists = { ...resolvedPaintBindings(graph, node), ...resolvedEffectBindings(graph, node) }
    const updates: Partial<SceneNode> = {
      ...resolvedNumericBindings(graph, node),
      ...resolvedValueBindings(graph, node),
      ...pickBy(lists, (list, field) => !isEqual(list, node[field]))
    }
    if (Object.keys(updates).length === 0) continue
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
