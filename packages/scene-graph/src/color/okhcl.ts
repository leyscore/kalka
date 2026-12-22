import { copyFill, copyStroke } from '../copy'
import { readAllPluginData, withAllPluginData } from '../plugin-data/field'
import { KALKA_PLUGIN_DATA } from '../plugin-data/fields'
import type { Fill, PluginDataEntry, SceneNode } from '../types'
import { normalizeOkHCL, okhclToRGBA, type OkHCLColor, type RenderColorSpace } from './profile'

export { okhclToRGBA, rgbaToOkHCL, type OkHCLColor } from './profile'

type PaintKind = 'fill' | 'stroke'

/** The color picked for one paint of a layer. The paint itself holds what a document can show. */
export interface OkHCLPayload {
  version: 1
  kind: PaintKind
  index: number
  color: OkHCLColor
}

export function serializeOkHCLPayload(payload: OkHCLPayload): string {
  return KALKA_PLUGIN_DATA.okhcl.encode(payload)
}

export function parseOkHCLPayload(value: string): OkHCLPayload | null {
  return KALKA_PLUGIN_DATA.okhcl.decode(value) ?? null
}

export function getNodeOkHCLPayloads({ pluginData }: SceneNode): OkHCLPayload[] {
  return readAllPluginData(pluginData, KALKA_PLUGIN_DATA.okhcl)
}

/** What can be done with the OkHCL color of a layer's fills, or of its strokes. */
interface OkHCLPaints {
  get: (node: SceneNode, index: number) => OkHCLPayload | null
  /** The changes that paint with an OkHCL color, in a document stored in `colorSpace`. */
  set: (
    node: SceneNode,
    index: number,
    color: OkHCLColor,
    colorSpace?: RenderColorSpace
  ) => Partial<SceneNode>
  /** The changes that forget the OkHCL color. The paint keeps the color it shows. */
  clear: (node: SceneNode, index: number) => Partial<SceneNode>
}

function okhclPaints(
  kind: PaintKind,
  repaint: (
    node: SceneNode,
    index: number,
    paint: Pick<Fill, 'color' | 'opacity'>
  ) => Partial<SceneNode>
): OkHCLPaints {
  const isFor = (payload: OkHCLPayload, index: number) =>
    payload.kind === kind && payload.index === index

  const replaced = (
    node: SceneNode,
    index: number,
    ...added: OkHCLPayload[]
  ): PluginDataEntry[] => {
    const others = getNodeOkHCLPayloads(node).filter((payload) => !isFor(payload, index))
    return withAllPluginData(node.pluginData, KALKA_PLUGIN_DATA.okhcl, [...others, ...added])
  }

  return {
    get: (node, index) =>
      getNodeOkHCLPayloads(node).find((payload) => isFor(payload, index)) ?? null,
    set: (node, index, picked, colorSpace) => {
      const color = okhclToRGBA(picked, colorSpace)
      const payload: OkHCLPayload = { version: 1, kind, index, color: normalizeOkHCL(picked) }
      return {
        ...repaint(node, index, { color, opacity: color.a }),
        pluginData: replaced(node, index, payload)
      }
    },
    clear: (node, index) => ({ pluginData: replaced(node, index) })
  }
}

/** The list with one paint in another color, every paint being a copy. */
function withPaint<T extends Fill>(
  paints: T[],
  index: number,
  { color, opacity }: Pick<Fill, 'color' | 'opacity'>,
  copy: (paint: T) => T,
  what: string
): T[] {
  if (!(index in paints)) throw new Error(`${what} ${index} not found`)
  return paints.map((paint, at) =>
    at === index ? { ...copy(paint), color, opacity } : copy(paint)
  )
}

export const {
  get: getFillOkHCL,
  set: setNodeFillOkHCL,
  clear: clearNodeFillOkHCL
} = okhclPaints('fill', ({ fills }, index, paint) => ({
  fills: withPaint(fills, index, paint, copyFill, 'Fill')
}))

export const {
  get: getStrokeOkHCL,
  set: setNodeStrokeOkHCL,
  clear: clearNodeStrokeOkHCL
} = okhclPaints('stroke', ({ strokes }, index, paint) => ({
  strokes: withPaint(strokes, index, paint, copyStroke, 'Stroke')
}))
