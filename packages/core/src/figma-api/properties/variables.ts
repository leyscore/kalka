import { omit } from 'es-toolkit/object'

import {
  EFFECT_BINDING_PROPERTIES,
  effectBindingField,
  parseEffectBindingField
} from '@kalka/scene-graph'

import { effectBindingIds } from '#core/figma-api/effects'
import type { LayerHandle } from '#core/figma-api/layer'
import type { MethodTable, PropertyTable } from '#core/figma-api/property'
import {
  aliasedVariableId,
  variableAlias,
  type FigmaVariableAlias
} from '#core/figma-api/variables'
import { reconcileVariableLayouts } from '#core/layout/variables'

/** Figma's names for the node fields Kalka stores under another name. */
const KALKA_BINDING_FIELDS: Readonly<Record<string, string>> = {
  characters: 'text',
  strokeTopWeight: 'borderTopWeight',
  strokeRightWeight: 'borderRightWeight',
  strokeBottomWeight: 'borderBottomWeight',
  strokeLeftWeight: 'borderLeftWeight'
}

const FIGMA_BINDING_FIELDS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(KALKA_BINDING_FIELDS).map(([figma, kalka]) => [kalka, figma])
)

const PAINT_BINDING = /^(fills|strokes)\/(\d+)\/color$/

type PaintKey = 'fills' | 'strokes'

/** Paints as Figma reads them: a bound paint names its variable in `boundVariables.color`. */
export function paintsWithBindings<Paint extends object>(
  paints: readonly Paint[],
  bindings: Readonly<Record<string, string>>,
  key: PaintKey
): Paint[] {
  return paints.map((paint, index) => {
    const variableId = bindings[`${key}/${index}/color`]
    return variableId ? { ...paint, boundVariables: { color: variableAlias(variableId) } } : paint
  })
}

/** Paints without Figma's `boundVariables`, which Kalka keeps on the layer rather than the paint. */
export function withoutPaintBindings<Paint extends object>(paints: readonly Paint[]): Paint[] {
  return paints.map((paint) => {
    if (!('boundVariables' in paint)) return paint
    const { boundVariables: _bindings, ...rest } = paint
    return rest as Paint
  })
}

/** The color variable a Figma paint is bound to, from its `boundVariables.color`. */
function paintVariableId(paint: object | undefined): string | null {
  if (!paint) return null
  const bindings: unknown = Reflect.get(paint, 'boundVariables')
  if (!bindings || typeof bindings !== 'object') return null
  return aliasedVariableId(Reflect.get(bindings, 'color'))
}

/**
 * Binds the layer's paints to the variables the assigned paints name, as Figma does on assigning
 * paints made with `figma.variables.setBoundVariableForPaint`, and unbinds the rest.
 */
export function applyPaintBindings(
  layer: LayerHandle,
  key: PaintKey,
  paints: readonly object[]
): void {
  const { scene, id } = layer
  const bound = layer.node.boundVariables
  let changed = false
  for (const field of Object.keys(bound)) {
    const match = field.match(PAINT_BINDING)
    if (match?.[1] !== key) continue
    const paint: object | undefined = paints[Number(match[2])]
    if (paintVariableId(paint) === bound[field]) continue
    scene.unbindVariable(id, field)
    changed = true
  }
  paints.forEach((paint, index) => {
    const variableId = paintVariableId(paint)
    const field = `${key}/${index}/color`
    if (!variableId || layer.node.boundVariables[field] === variableId) return
    scene.bindVariable(id, field, variableId)
    changed = true
  })
  if (changed) reconcileVariableLayouts(scene, { subtrees: [id] })
}

/**
 * Binds the layer's effects to the variables the assigned effects name in `boundVariables`, as
 * Figma does on assigning effects made with `figma.variables.setBoundVariableForEffect`, and
 * unbinds the rest.
 */
export function applyEffectBindings(layer: LayerHandle, effects: readonly object[]): void {
  const { scene, id } = layer
  const wanted = effects.map(effectBindingIds)
  let changed = false
  for (const [field, variableId] of Object.entries(layer.node.boundVariables)) {
    const binding = parseEffectBindingField(field)
    if (!binding || wanted[binding.index]?.[binding.property] === variableId) continue
    scene.unbindVariable(id, field)
    changed = true
  }
  wanted.forEach((ids, index) => {
    for (const property of EFFECT_BINDING_PROPERTIES) {
      const variableId = ids[property]
      const field = effectBindingField(index, property)
      if (!variableId || layer.node.boundVariables[field] === variableId) continue
      scene.bindVariable(id, field, variableId)
      changed = true
    }
  })
  if (changed) reconcileVariableLayouts(scene, { subtrees: [id] })
}

function figmaBoundVariables(
  bindings: Readonly<Record<string, string>>
): Record<string, FigmaVariableAlias | FigmaVariableAlias[]> {
  const result: Record<string, FigmaVariableAlias | FigmaVariableAlias[]> = {}
  const paints: Record<PaintKey, [number, FigmaVariableAlias][]> = { fills: [], strokes: [] }
  for (const [field, variableId] of Object.entries(bindings)) {
    const match = field.match(PAINT_BINDING)
    if (match) paints[match[1] as PaintKey].push([Number(match[2]), variableAlias(variableId)])
    else if (!field.includes('/'))
      result[FIGMA_BINDING_FIELDS[field] ?? field] = variableAlias(variableId)
  }
  for (const key of ['fills', 'strokes'] as const) {
    if (paints[key].length > 0) {
      result[key] = paints[key].sort(([a], [b]) => a - b).map(([, alias]) => alias)
    }
  }
  return result
}

const relayOut = ({ scene, id }: LayerHandle) => reconcileVariableLayouts(scene, { subtrees: [id] })

export const variableProperties = {
  boundVariables: {
    get: ({ node }): Readonly<Record<string, FigmaVariableAlias | readonly FigmaVariableAlias[]>> =>
      Object.freeze(figmaBoundVariables(node.boundVariables))
  },
  /** The mode set on this layer itself, by collection. */
  explicitVariableModes: {
    get: ({ node }): Readonly<Record<string, string>> => Object.freeze({ ...node.variableModes })
  },
  /** The mode in effect here for every collection that has one. */
  resolvedVariableModes: {
    get({ scene, node }): Readonly<Record<string, string>> {
      const modes = [...scene.variableCollections.keys()].map(
        (collection) => [collection, scene.getNodeVariableModeId(node.id, collection)] as const
      )
      return Object.freeze(
        Object.fromEntries(
          modes.flatMap(([collection, mode]) => (mode ? [[collection, mode]] : []))
        )
      )
    }
  }
} satisfies PropertyTable

/** A variable or a collection as scripts pass it: Figma's object, or for a collection its ID. */
type Named = { readonly id: string }

const collectionIdOf = (collection: Named | string): string =>
  typeof collection === 'string' ? collection : collection.id

export const variableMethods = {
  setBoundVariable(layer, field: string, variable: Named | null): void {
    const { scene, id } = layer
    const stored = KALKA_BINDING_FIELDS[field] ?? field
    try {
      if (variable) scene.bindVariable(id, stored, variable.id)
      else scene.unbindVariable(id, stored)
    } catch (refusal) {
      const reason = refusal instanceof Error ? refusal.message : String(refusal)
      throw new Error(`in setBoundVariable: ${reason}`)
    }
    relayOut(layer)
  },
  setExplicitVariableModeForCollection(layer, given: Named | string, modeId: string): void {
    const id = collectionIdOf(given)
    const collection = layer.scene.variableCollections.get(id)
    if (!collection) throw new Error(`Variable collection "${id}" not found`)
    if (!collection.modes.some((mode) => mode.modeId === modeId)) {
      throw new Error(`Invalid modeId "${modeId}" for the collection ${collection.name}`)
    }
    layer.change({ variableModes: { ...layer.node.variableModes, [id]: modeId } })
    relayOut(layer)
  },
  clearExplicitVariableModeForCollection(layer, given: Named | string): void {
    layer.change({ variableModes: omit(layer.node.variableModes, [collectionIdOf(given)]) })
    relayOut(layer)
  }
} satisfies MethodTable
