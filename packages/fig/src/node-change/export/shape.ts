import { effectiveFigmaSourcePayload } from '#fig/source-metadata'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import {
  DEFAULT_STROKE_MITER_LIMIT,
  DEFAULT_STROKE_WEIGHT,
  type Effect,
  type LayoutGrid,
  type SceneNode
} from '@kalka/scene-graph'
import { layoutGridCount } from '@kalka/scene-graph/layout-guides'

import { computeExportTransform } from '../basics'
import { exportCanvasGuides } from '../canvas-guides'
import { fillToKiwiPaint, kiwiEffectKindFields, kiwiEffectType, safeColor } from '../paint'
import { effectWithVariableBindings } from '../variable/export'
import { toKiwiWindingRule } from '../vector/geometry'
import {
  buildStyleOverrideTable,
  encodeVectorNetworkBlob,
  type StyleOverride
} from '../vector/network'
import type { LayerDraft } from './draft'
import { writtenPaints } from './paints'

const BORDERS = [
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight'
] as const

const CORNERS = {
  topLeftRadius: 'rectangleTopLeftCornerRadius',
  topRightRadius: 'rectangleTopRightCornerRadius',
  bottomLeftRadius: 'rectangleBottomLeftCornerRadius',
  bottomRightRadius: 'rectangleBottomRightCornerRadius'
} as const

/** Effects Kalka reads; a layer whose file has others keeps them all as the file has them. */
const KNOWN_EFFECTS = new Set<unknown>([
  'DROP_SHADOW',
  'INNER_SHADOW',
  'LAYER_BLUR',
  'BACKGROUND_BLUR',
  'FOREGROUND_BLUR',
  'NOISE',
  'GRAIN',
  'GLASS'
])

/**
 * A layer's box. Figma's own size and matrix are kept as a pair: import may have widened the box
 * around what the layer draws, and one without the other would turn it about another center.
 */
export function writtenBox(node: SceneNode): Pick<NodeChange, 'size' | 'transform'> {
  const { rawSize, rawTransform } = effectiveFigmaSourcePayload(node)
  return {
    size: rawSize && rawTransform ? { ...rawSize } : { x: node.width, y: node.height },
    transform: rawTransform ? { ...rawTransform } : computeExportTransform(node)
  }
}

/** Figma keeps on the layer what each stroke holds in Kalka; a layer's first stroke says it. */
function writeStroke({ node, record, saved }: LayerDraft): void {
  const stroke = node.strokes.at(0)
  if (stroke) Object.assign(record, { strokeWeight: stroke.weight, strokeAlign: stroke.align })
  else {
    // Without strokes, a layer still has the weight and side its next one takes.
    if (node.strokeWeight !== DEFAULT_STROKE_WEIGHT || 'strokeWeight' in saved)
      record.strokeWeight = node.strokeWeight
    if (node.strokeAlign !== 'CENTER' || 'strokeAlign' in saved)
      record.strokeAlign = node.strokeAlign
  }
  const dashes = stroke ? (stroke.dashPattern ?? []) : node.dashPattern
  if (dashes.length > 0 || 'dashPattern' in saved) record.dashPattern = dashes
  if (node.strokeCap !== 'NONE') record.strokeCap = node.strokeCap
  // Figma reads a layer without a join as beveled, and always saves it, pointed corners included.
  record.strokeJoin = node.strokeJoin
  if (node.strokeMiterLimit !== DEFAULT_STROKE_MITER_LIMIT || 'miterLimit' in saved)
    record.miterLimit = node.strokeMiterLimit
  if (!node.independentStrokeWeights) return
  record.borderStrokeWeightsIndependent = true
  for (const border of BORDERS) record[border] = node[border]
}

function writeCorners({ node, record, saved }: LayerDraft): void {
  if (node.cornerRadius > 0) record.cornerRadius = node.cornerRadius
  if (node.cornerSmoothing > 0 || 'cornerSmoothing' in saved)
    record.cornerSmoothing = node.cornerSmoothing
  const corners = Object.entries(CORNERS) as [keyof typeof CORNERS, string][]
  if (!node.independentCorners && !corners.some(([corner]) => node[corner] > 0)) return
  for (const [corner, field] of corners) Object.assign(record, { [field]: node[corner] })
  // Figma's files may give each corner a radius without saying that they differ.
  const flag = node.source.id ? saved.rectangleCornerRadiiIndependent : undefined
  record.rectangleCornerRadiiIndependent =
    typeof flag === 'boolean' ? flag : node.independentCorners
}

function hasUnknownEffects({ saved: { effects } }: LayerDraft): boolean {
  if (!Array.isArray(effects)) return false
  return effects.some(
    (effect: unknown) =>
      typeof effect === 'object' &&
      effect !== null &&
      'type' in effect &&
      !KNOWN_EFFECTS.has(effect.type)
  )
}

function writtenEffect({ session, node }: LayerDraft, effect: Effect, index: number) {
  const { offset, radius, spread, visible, showShadowBehindNode } = effect
  const written = {
    type: kiwiEffectType(effect.type),
    color: safeColor(effect.color),
    blendMode: effect.blendMode ?? 'NORMAL',
    offset,
    radius,
    spread,
    visible,
    showShadowBehindNode,
    ...kiwiEffectKindFields(effect)
  }
  return effectWithVariableBindings(session.graph, node, index, written, session.variableGuids)
}

/**
 * A layout guide as records hold it: stripes along an axis, or a grid. A guide may come in those
 * words or in the plugin API's (`COLUMNS`, `count`, `alignment`).
 */
function writtenLayoutGrid(grid: LayoutGrid): LayoutGrid {
  const { pattern, visible = true, offset = 0, gutterSize = 0 } = grid
  const isGrid = pattern === 'GRID'
  const acrossY = pattern === 'ROWS' || (pattern !== 'COLUMNS' && grid.axis === 'Y')
  return {
    pattern: isGrid ? 'GRID' : 'STRIPES',
    axis: acrossY ? 'Y' : 'X',
    type: grid.type ?? grid.alignment ?? 'STRETCH',
    numSections: layoutGridCount(grid),
    // A new grid of Figma's has cells of 10 px.
    sectionSize: grid.sectionSize ?? (isGrid ? 10 : 0),
    color: grid.color ?? { r: 1, g: 0, b: 0, a: 0.1 },
    visible,
    offset,
    gutterSize
  }
}

function writeSharedStyles({ session, node, record }: LayerDraft): void {
  if (node.fillStyleId) record.styleIdForFill = session.style(node.fillStyleId)
  if (node.strokeStyleId) record.styleIdForStrokeFill = session.style(node.strokeStyleId)
  if (node.textStyleId) record.styleIdForText = session.style(node.textStyleId)
  if (node.effectStyleId) record.styleIdForEffect = session.style(node.effectStyleId)
  if (node.gridStyleId) record.styleIdForGrid = session.style(node.gridStyleId)
}

/** How a layer looks, besides its strokes' paints and its outlines, and how it follows its parent. */
export function writeAppearance(draft: LayerDraft): void {
  const { session, node, record } = draft
  // Left out for a layer that passes through, as that is how Figma reads its absence.
  if (node.blendMode !== 'PASS_THROUGH') record.blendMode = node.blendMode
  if (node.locked) record.locked = true
  if (node.fills.length > 0) record.fillPaints = writtenPaints(session, node, 'fills')
  if (node.effects.length > 0 && !hasUnknownEffects(draft))
    record.effects = node.effects.map((effect, index) => writtenEffect(draft, effect, index))
  writeStroke(draft)
  writeCorners(draft)
  writeSharedStyles(draft)
  if (node.type !== 'VECTOR') record.frameMaskDisabled = !node.clipsContent
  if (node.layoutGrids.length > 0) record.layoutGrids = node.layoutGrids.map(writtenLayoutGrid)
  if (node.guides.length > 0) record.guides = exportCanvasGuides(node.guides)
  if (node.horizontalConstraint !== 'MIN') record.horizontalConstraint = node.horizontalConstraint
  if (node.verticalConstraint !== 'MIN') record.verticalConstraint = node.verticalConstraint
  if (node.arcData) record.arcData = { ...node.arcData }
  if (!node.autoRename) record.autoRename = false
}

function writeMask({ node, record }: LayerDraft): void {
  if (!node.isMask) return
  record.mask = true
  record.maskType = node.maskType === 'VECTOR' ? 'OUTLINE' : node.maskType
  if (node.maskIsOutline) record.maskIsOutline = true
}

/**
 * A layer's outlines and the network they come from, unless its file's own still hold. A region
 * with paints of its own has an entry in the style table: without paints it is filled with
 * nothing, not with the layer's fills.
 */
export function writeOutlines(draft: LayerDraft): void {
  const { session, node, record, saved } = draft
  writeMask(draft)
  const keepsOutlines = 'fillGeometry' in saved || 'strokeGeometry' in saved
  const fillOutlines = keepsOutlines ? [] : node.fillGeometry
  const strokeOutlines = keepsOutlines ? [] : node.strokeGeometry
  const network = node.type === 'VECTOR' && !('vectorData' in saved) ? node.vectorNetwork : null

  const { table, styleToId } = network
    ? buildStyleOverrideTable(network)
    : { table: [] as StyleOverride[], styleToId: undefined }
  const fillStyles = fillOutlines.map(({ fills }) => {
    if (!fills) return 0
    const styleID = table.length + 1
    table.push({ styleID, fillPaints: fills.map(fillToKiwiPaint) })
    return styleID
  })

  const vectorData: Record<string, unknown> = {}
  if (network) {
    // Editing a vector, Figma fills its regions again from the network, so it says their styles too.
    const regionStyles = network.regions.length === fillStyles.length ? fillStyles : undefined
    const blob = encodeVectorNetworkBlob(network, styleToId, regionStyles)
    vectorData.vectorNetworkBlob = session.addBlob(blob)
    vectorData.normalizedSize = { x: node.width, y: node.height }
  }
  if (table.length > 0) vectorData.styleOverrideTable = table
  if (network || table.length > 0) record.vectorData = vectorData

  const outline = ({ windingRule, commandsBlob }: SceneNode['fillGeometry'][number]) => ({
    windingRule: toKiwiWindingRule(windingRule),
    commandsBlob: session.addBlob(commandsBlob)
  })
  if (fillOutlines.length > 0)
    record.fillGeometry = fillOutlines.map((geometry, index) => {
      const styleID = fillStyles[index]
      return styleID ? { ...outline(geometry), styleID } : outline(geometry)
    })
  if (strokeOutlines.length > 0) record.strokeGeometry = strokeOutlines.map(outline)
}
