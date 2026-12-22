import {
  CLEARED_STYLE,
  OVERRIDE_FIELDS,
  SCENE_OVERRIDE_FIELDS,
  type OverrideField,
  type RawOverrideField
} from '#fig/instance-overrides/fields'
import type { SymbolOverride } from '#fig/instance-overrides/types'
import { isEqual } from 'es-toolkit'

import { guidToString } from '@kalka/kiwi/fig/guid'
import {
  forEachInstanceOverride,
  ownsSlotContent,
  scaleNodeChanges,
  type SceneNode,
  type Stroke
} from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'

import { pathInInstance } from '../instance/geometry'
import { mergeVariableConsumptionMaps } from '../variable/bindings'
import { overrideVariableBindingEntry } from '../variable/export'
import { fillsOwnSizingAxis, HUG } from './layout'
import { writtenPaints } from './paints'
import type { ExportSession, KiwiNodeChange } from './session'

const BINDING = 'boundVariables/'
const PAINT_BINDING = /^(fills|strokes)\/\d+\/color$/

/** What Figma keeps on a layer that Kalka keeps on each of its strokes. */
const STROKE_FIELDS = {
  weight: 'strokeWeight',
  align: 'strokeAlign',
  dashPattern: 'dashPattern'
} as const satisfies Partial<Record<keyof Stroke, RawOverrideField>>

/** Writes the fields of a layer's record that say how it looks and lays out its content. */
export type StyleWriter = (session: ExportSession, layer: SceneNode) => KiwiNodeChange

/** A layer of an instance, itself included, that has values of its own. */
interface ClaimedLayer {
  session: ExportSession
  owner: SceneNode
  node: SceneNode
  /** The GUIDs that find the layer from the instance's component. */
  path: GUID[]
  /** The layer's own record in its component's units, as claims are; written when first asked for. */
  style: () => KiwiNodeChange
}

function claimedLayer(
  session: ExportSession,
  owner: SceneNode,
  id: string,
  writeStyle: StyleWriter
): ClaimedLayer | undefined {
  const layer = session.graph.getNode(id)
  const path =
    layer && pathInInstance(session.graph, owner, layer, (source) => session.overrideGuid(source))
  if (!path) return undefined
  const node = session.resolve(layer)
  const { componentScale } = owner
  let record: KiwiNodeChange | undefined
  const style = () => {
    if (record) return record
    const unscaled =
      componentScale === 1
        ? node
        : { ...node, ...scaleNodeChanges(node, 1 / componentScale, false) }
    record = writeStyle(session, unscaled)
    return record
  }
  return { session, owner, node, path, style }
}

/** A field as the layer's own record has it, or what Figma takes its absence for. */
function styleField({ style }: ClaimedLayer, raw: RawOverrideField): SymbolOverride {
  const record = style()
  const { absent }: OverrideField = OVERRIDE_FIELDS[raw]
  const value = raw in record ? record[raw] : absent
  return value === undefined ? {} : { [raw]: value }
}

/** What a layer's strokes changed besides their paint; the rest still follows the component. */
function strokeClaim(layer: ClaimedLayer): SymbolOverride {
  const { session, node } = layer
  const claim = { strokePaints: writtenPaints(session, node, 'strokes') }
  const [stroke] = node.strokes as [Stroke?]
  if (!stroke) return claim
  const original = node.componentId ? session.graph.getNode(node.componentId) : undefined
  const before = original?.strokes.at(0)
  for (const [field, raw] of Object.entries(STROKE_FIELDS) as [
    keyof typeof STROKE_FIELDS,
    RawOverrideField
  ][])
    if (!isEqual(stroke[field], before?.[field])) Object.assign(claim, styleField(layer, raw))
  return claim
}

/** What a layer's sizing is claimed as: an axis it fills stays fixed, as Figma lets hugging win. */
function layoutClaim({ session, node }: ClaimedLayer, raw: RawOverrideField, value: unknown) {
  if (raw !== 'stackPrimarySizing' && raw !== 'stackCounterSizing') return { [raw]: value }
  const hugs = value === 'HUG' && !fillsOwnSizingAxis(session.graph, node, raw)
  return { [raw]: hugs ? HUG : 'FIXED' }
}

/** One of Figma's fields of a claim; lengths go in the units of the instance's component. */
function rawClaim(
  layer: ClaimedLayer,
  raw: RawOverrideField,
  { kind }: OverrideField,
  field: keyof SceneNode,
  saved: unknown
): SymbolOverride {
  const { session, node, owner, style } = layer
  const value = node[field]
  switch (kind) {
    case 'scalar':
    case 'visible':
      return { [raw]: value }
    case 'text': {
      // The styles and lines are those of the layer's own record.
      const characters = field === 'text' && typeof saved === 'string' ? saved : node.text
      return { textData: { ...style().textData, characters } }
    }
    case 'text-style':
      return node.textStyleId
        ? { styleIdForText: session.style(node.textStyleId) }
        : { styleIdForText: structuredClone(CLEARED_STYLE) }
    case 'paint':
      return raw === 'fillPaints'
        ? { fillPaints: writtenPaints(session, node, 'fills') }
        : strokeClaim(layer)
    case 'size': {
      const { width, height } = node
      return { size: { x: width / owner.componentScale, y: height / owner.componentScale } }
    }
    case 'layout-distance':
      return typeof value === 'number' ? { [raw]: value / owner.componentScale } : {}
    case 'layout-mode':
      return layoutClaim(layer, raw, value)
    default:
      return styleField(layer, raw)
  }
}

function bindingClaim({ session, node, owner }: ClaimedLayer, field: string): SymbolOverride {
  const side = PAINT_BINDING.exec(field)?.[1]
  if (side === 'fills') return { fillPaints: writtenPaints(session, node, 'fills') }
  if (side === 'strokes') return { strokePaints: writtenPaints(session, node, 'strokes') }
  const { graph, variableGuids } = session
  const entry = overrideVariableBindingEntry(field, node, owner, graph, variableGuids)
  return entry ? { parameterConsumptionMap: { entries: [entry] } } : {}
}

/** What an override of one of Kalka's fields says in Figma's; nothing for one it does not have. */
function claimOf(layer: ClaimedLayer, field: string, saved: unknown): SymbolOverride {
  const { session, node } = layer
  if (field === 'componentId') {
    const main = node.type === 'INSTANCE' && node.componentId
    const overriddenSymbolID = main ? session.nodeGuid(main) : undefined
    return overriddenSymbolID ? { overriddenSymbolID } : {}
  }
  if (field.startsWith(BINDING)) return bindingClaim(layer, field.slice(BINDING.length))
  const claim: SymbolOverride = {}
  const sceneField = field as keyof SceneNode
  for (const { raw, field: definition } of SCENE_OVERRIDE_FIELDS.get(sceneField) ?? [])
    Object.assign(claim, rawClaim(layer, raw, definition, sceneField, saved))
  return claim
}

/**
 * Everything an instance and those nested in it change of their components, each change on the
 * full path of its layer. Figma has no path to the content of the instance's own slots: that is
 * written as layers.
 */
export function instanceClaims(
  session: ExportSession,
  owner: SceneNode,
  writeStyle: StyleWriter
): SymbolOverride[] {
  const claims: SymbolOverride[] = []
  const layers = new Map<string, ClaimedLayer | undefined>()
  const layerOf = (id: string) => {
    if (!layers.has(id)) layers.set(id, claimedLayer(session, owner, id, writeStyle))
    return layers.get(id)
  }
  const collect = (node: SceneNode): void => {
    if (node.type === 'INSTANCE')
      forEachInstanceOverride(node.instanceOverrides, (id, field, value) => {
        const layer = layerOf(id || node.id)
        const claim = layer && claimOf(layer, field, value)
        if (claim && Object.keys(claim).length > 0)
          claims.push({ guidPath: { guids: [...layer.path] }, ...claim })
      })
    if (!ownsSlotContent(session.graph, node)) session.graph.getChildren(node.id).forEach(collect)
  }
  collect(owner)
  return claims
}

function pathKey({ guidPath }: SymbolOverride): string {
  return (guidPath?.guids ?? []).map(guidToString).join('/')
}

/**
 * Adds claims to those a file had. A claim on a layer that has some already goes into the last of
 * them, where Figma reads it from.
 */
export function mergeOverrides(overrides: SymbolOverride[], claims: SymbolOverride[]): void {
  const places = new Map(overrides.map((override, index) => [pathKey(override), index]))
  for (const claim of claims) {
    const path = pathKey(claim)
    const place = path ? places.get(path) : undefined
    if (place === undefined) places.set(path, overrides.push(claim) - 1)
    else {
      const before = overrides[place]
      overrides[place] = { ...before, ...claim, ...mergeVariableConsumptionMaps(before, claim) }
    }
  }
}
