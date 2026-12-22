import { isEqual } from 'es-toolkit/predicate'

import type { NodeChange, Paint } from '@kalka/kiwi/fig/codec'
import {
  setInstanceOverride,
  type InstanceOverrideField,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { recordVariableBindingClaims } from './bindings/variables'
import { OVERRIDE_FIELDS, type OverrideField, type RawOverrideField } from './fields'
import { resolveOccurrencePath } from './occurrence/path'
import type { InstanceOccurrence, InstancePropertyClaim } from './occurrence/types'

/** A field an instance changes on one of its layers, with the value it has there. */
type RecordedOverride = [field: InstanceOverrideField, value: unknown]

/** A layer to record changes on, with what the file says of it. */
interface ClaimedLayer {
  layer: SceneNode
  record: NodeChange
  /** The component's layer it shows. */
  source: SceneNode | undefined
}

const CLAIMABLE = Object.entries(OVERRIDE_FIELDS) as [RawOverrideField, OverrideField][]

function record(
  { id, instanceOverrides }: SceneNode,
  layer: SceneNode,
  overrides: Iterable<RecordedOverride>
): void {
  for (const [field, value] of overrides)
    setInstanceOverride(instanceOverrides, id, layer.id, field, value)
}

/** Whether a value in a claim sets anything, for the kinds that can hold nothing. */
function isSet({ kind }: OverrideField, value: unknown, layer: SceneNode): boolean {
  // A claim can hold the saved layout of a text without its characters.
  if (kind === 'text') return typeof value === 'object' && value !== null && 'characters' in value
  return kind !== 'text-style' || Boolean(layer.textStyleId)
}

/**
 * Whether a claim on a font or its size also changes the line height in pixels, which it does
 * when Figma keeps it relative: to the height of the font, or to the size of it.
 */
function resizesLines(raw: RawOverrideField, { type, lineHeight }: NodeChange): boolean {
  if (type !== 'TEXT') return false
  const units = lineHeight?.units ?? 'PERCENT'
  if (raw === 'fontName') return units === 'PERCENT'
  return raw === 'fontSize' && (units === 'PERCENT' || units === 'RAW')
}

/**
 * The variables in the paints of a claim, which are the instance's own like the paints: without
 * them, the next sync would bind the component's again.
 */
function* paintBindings(
  paints: unknown,
  scene: keyof SceneNode,
  { boundVariables }: SceneNode
): Generator<RecordedOverride> {
  if (!Array.isArray(paints)) return
  const bound = (paints as Paint[]).flatMap(({ colorVar }, index) =>
    colorVar?.value?.alias ? `${scene}/${index}/color` : []
  )
  for (const field of bound) yield [`boundVariables/${field}`, boundVariables[field] ?? null]
  if (bound.length > 0) yield ['boundVariables', true]
}

function* claimedOverrides(
  { properties }: InstancePropertyClaim,
  { layer, record: saved, source }: ClaimedLayer
): Generator<RecordedOverride> {
  for (const [raw, field] of CLAIMABLE) {
    if (!(raw in properties) || !isSet(field, properties[raw], layer)) continue
    for (const scene of field.scene) {
      const value = layer[scene]
      // A claim holds all the plugin data of a layer, also what is still the component's.
      if (field.kind === 'plugin-data' && isEqual(value, source?.[scene])) continue
      yield [scene, structuredClone(value)]
    }
    if (resizesLines(raw, saved)) yield ['lineHeight', layer.lineHeight]
    if (field.kind === 'paint') yield* paintBindings(properties[raw], field.scene[0], layer)
  }
}

/** Records on an instance the values it sets, on itself and on the layers in it. */
export function recordPropertyClaims(
  graph: SceneGraph,
  layers: ReadonlyMap<InstanceOccurrence, SceneNode>
): void {
  for (const [occurrence, instance] of layers) {
    if (instance.type !== 'INSTANCE') continue
    for (const claim of occurrence.propertyClaims) {
      const target = resolveOccurrencePath(occurrence, claim.path)
      const layer = layers.get(target)
      if (!layer) throw new Error(`No layer was built for ${target.sourceId}, which is claimed`)
      const source = graph.getNode(layer.componentId ?? '')
      record(instance, layer, claimedOverrides(claim, { layer, record: target.properties, source }))
      recordVariableBindingClaims(instance, layer, claim.properties as NodeChange)
    }
  }
}

/** Records on an instance whether it shows a layer in it, and what a nested instance shows. */
export function recordNestedLayer(
  instance: SceneNode,
  layer: SceneNode,
  { bindingClaims, mainComponentId }: InstanceOccurrence,
  source: SceneNode | undefined
): void {
  const overrides: RecordedOverride[] = []
  if (bindingClaims.some(({ origin, field }) => origin === 'assignment' && field === 'visible'))
    overrides.push(['visible', layer.visible])
  if (mainComponentId !== null && source) {
    overrides.push(['sourceComponentId', source.id])
    if (source.componentId !== layer.componentId) overrides.push(['componentId', layer.componentId])
  }
  record(instance, layer, overrides)
}
