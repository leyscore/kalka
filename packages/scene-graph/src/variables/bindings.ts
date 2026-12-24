import { compact } from 'es-toolkit/array'
import { clamp } from 'es-toolkit/math'
import { pick, pickBy } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { copyEffects, copyFills, copyStrokes } from '../copy'
import { STYLE_LINK_FIELDS } from '../fields/families'
import type { SceneGraph } from '../index'
import { hasInstanceOverride } from '../instances'
import { isInstance, layersInside } from '../tree'
import type { Effect, SceneNode, VariableValue } from '../types'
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

const PAINT_COLOR = /^(?:fills|strokes)\/(\d+)\/color$/

/**
 * What a layer's variables give it in its mode. Each method answers for some of its fields, and
 * only with those that a variable changes.
 */
export class BoundValues {
  constructor(
    private readonly graph: SceneGraph,
    private readonly node: SceneNode,
    private readonly fallback: VariableModeFallback = 'active'
  ) {}

  /**
   * The numbers, scaled as the layer was. A size that an instance changed for itself no longer
   * follows its variable.
   */
  numbers(): Partial<SceneNode> {
    const { node } = this
    const updates: Partial<SceneNode> = {}
    for (const [field, variableId] of Object.entries(node.boundVariables)) {
      if (!isNumericVariableBindingField(field)) continue
      if ((field === 'width' || field === 'height') && this.isOverridden(field)) continue
      const value = this.number(variableId, node.variableBindingScales[field])
      if (value === undefined) continue
      const drawn = field === 'opacity' ? clamp(value, 0, 1) : value
      if (drawn !== Reflect.get(node, field)) Reflect.set(updates, field, drawn)
    }
    return updates
  }

  /**
   * The text, font family and visibility. Those an instance overrides, which typing in a layer or
   * toggling its eye records, keep their own value, as an overridden width or height does. Whoever
   * asks for a font family loads its faces, which the editor does after a variable or mode change.
   */
  content(): Partial<SceneNode> {
    const { node } = this
    const updates: Partial<SceneNode> = {}
    if (node.type === 'TEXT') {
      const text = variableText(this.own('text'))
      if (text !== undefined && text !== node.text) updates.text = text
      const family = this.own('fontFamily')
      if (typeof family === 'string' && family.trim() && family !== node.fontFamily)
        updates.fontFamily = family
    }
    // Figma binds visibility to text too, and shows the layer when the text reads as true.
    const visible = variableTruthy(this.own('visible'))
    if (visible !== undefined && visible !== node.visible) updates.visible = visible
    return updates
  }

  /**
   * The fills and strokes with a color of a variable. A paint takes the whole color, alpha
   * included, the way Figma stores it: at full alpha, with the alpha as the paint's opacity.
   */
  paints(): Partial<Pick<SceneNode, 'fills' | 'strokes'>> {
    const { graph, node } = this
    const changes: ReturnType<BoundValues['paints']> = {}
    for (const [field, variableId] of Object.entries(node.boundVariables)) {
      const index = Number(PAINT_COLOR.exec(field)?.[1])
      const list = field.startsWith('fills') ? 'fills' : 'strokes'
      if (Number.isNaN(index) || !node[list].at(index)) continue
      const color = graph.resolveColorVariableForNode(node.id, variableId, this.fallback)
      if (!color) continue
      if (list === 'fills') changes.fills ??= copyFills(node.fills)
      else changes.strokes ??= copyStrokes(node.strokes)
      const paint = changes[list]?.at(index)
      if (paint) Object.assign(paint, { color: { ...color, a: 1 }, opacity: color.a })
    }
    return changes
  }

  /**
   * The effects with a color of a variable, which has the opacity of the effect too, or a number
   * for their blur, spread or offset.
   */
  effects(): Partial<Pick<SceneNode, 'effects'>> {
    const { graph, node } = this
    let effects: Effect[] | undefined
    for (const [field, variableId] of Object.entries(node.boundVariables)) {
      const target = parseEffectBindingField(field)
      if (!target || !node.effects.at(target.index)) continue
      if (target.property === 'color') {
        const color = graph.resolveColorVariableForNode(node.id, variableId, this.fallback)
        if (!color) continue
        effects ??= copyEffects(node.effects)
        effects[target.index].color = { ...color }
      } else {
        const value = this.number(variableId)
        if (value === undefined) continue
        effects ??= copyEffects(node.effects)
        setEffectNumber(effects[target.index], target.property, value)
      }
    }
    return effects ? { effects } : {}
  }

  /** A number variable's value, unless it is no size that can be drawn. */
  private number(variableId: string, scale = 1): number | undefined {
    const value = this.graph.resolveNumberVariableForNode(this.node.id, variableId, this.fallback)
    if (value === undefined || !Number.isFinite(value) || !Number.isFinite(value * scale))
      return undefined
    return value * scale
  }

  /** The value of a field that is bound, and that no instance has changed for itself. */
  private own(field: 'text' | 'visible' | 'fontFamily') {
    const variableId = this.node.boundVariables[field]
    if (!variableId || this.isOverridden(field)) return undefined
    return this.graph.resolveVariableForNode(this.node.id, variableId, this.fallback)
  }

  private isOverridden(field: string): boolean {
    return hasInstanceOverride(this.graph, this.node.id, field)
  }
}

function setEffectNumber(effect: Effect, property: EffectBindingProperty, value: number): void {
  if (property === 'radius') effect.radius = Math.max(0, value)
  else if (property === 'spread') effect.spread = value
  else if (property === 'offsetX') effect.offset.x = value
  else if (property === 'offsetY') effect.offset.y = value
}

/**
 * Where to look for bound layers after a change: wherever these variables are used, even through an
 * alias, or anywhere below these layers. It is the whole document when left out.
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
    const bound = new BoundValues(graph, node)
    const lists = { ...bound.paints(), ...bound.effects() }
    const updates: Partial<SceneNode> = {
      ...bound.numbers(),
      ...bound.content(),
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
