import type {
  DerivedTextGlyph,
  Effect,
  Fill,
  GeometryPath,
  LayoutGrid,
  SceneNode,
  Stroke,
  StyleRun,
  VectorNetwork,
  VectorRegion
} from './'
import { geometryCommandCoordCount } from './geometry'
import { cloneInstanceOverrideState } from './instance-overrides'
import { createDefaultSourceMetadata } from './node-defaults'
import { copyPrototypeFields } from './prototype'

/**
 * Copies of what layers hold, down to the last nested object. Copying runs for every layer of a
 * pasted tree or a new instance, and knowing what is nested where is some twenty times faster than
 * `structuredClone`, which is left for the fields that few layers have.
 */

/** The value, with what it holds in `fields` copied too, where that is an object or a list. */
function copyWith<T extends object>(value: T, fields: readonly (keyof T)[]): T {
  const copy = { ...value }
  for (const field of fields) {
    const nested = value[field]
    if (Array.isArray(nested)) copy[field] = nested.slice() as typeof nested
    else if (typeof nested === 'object' && nested !== null) copy[field] = { ...nested }
  }
  return copy
}

function copyItems<T extends object>(items: readonly T[] | undefined): T[] {
  return (items ?? []).map((item) => ({ ...item }))
}

/**
 * A copy like that of `structuredClone`, of a value made of plain records and lists, as a layer is.
 * Anything else inside it, such as bytes, is left to `structuredClone`. It is for keeping
 * thousands of layers as they are before a gesture writes them all.
 */
export function copyDeep<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map(copyDeep) as T
  if (Object.getPrototypeOf(value) !== Object.prototype) return structuredClone(value)
  const copy: Record<string, unknown> = {}
  for (const [key, held] of Object.entries(value)) copy[key] = copyDeep(held)
  return copy as T
}

const PAINT_OBJECTS = [
  'gradientTransform',
  'gradientFocus',
  'imageTransform',
  'patternSpacing',
  'noiseSize',
  'filters'
] as const satisfies readonly (keyof Fill)[]

/** Copies a paint of any kind; what a stroke adds to a fill comes along. */
export function copyFill<T extends Fill>(paint: T): T {
  const copy = copyWith<T>(paint, PAINT_OBJECTS)
  copy.color = { ...paint.color }
  if (paint.gradientStops) {
    copy.gradientStops = paint.gradientStops.map((stop) => copyWith(stop, ['color']))
  }
  return copy
}

export function copyFills(fills: readonly Fill[]): Fill[] {
  return fills.map((fill) => copyFill(fill))
}

export function copyStroke(stroke: Stroke): Stroke {
  const copy = copyFill(stroke)
  if (stroke.dashPattern) copy.dashPattern = Array.from(stroke.dashPattern)
  return copy
}

export function copyStrokes(strokes: readonly Stroke[]): Stroke[] {
  return strokes.map(copyStroke)
}

export function copyEffect(effect: Effect): Effect {
  const copy = copyWith(effect, ['startOffset', 'endOffset', 'secondaryColor'])
  copy.color = { ...effect.color }
  copy.offset = { ...effect.offset }
  return copy
}

export function copyEffects(effects: readonly Effect[]): Effect[] {
  return effects.map(copyEffect)
}

export function copyLayoutGrids(grids: readonly LayoutGrid[]): LayoutGrid[] {
  return grids.map((grid) => copyWith(grid, ['color']))
}

export function copyStyleRun(run: StyleRun): StyleRun {
  const style = copyWith(run.style, ['hyperlink'])
  if (style.fills) style.fills = copyFills(style.fills)
  if (style.textDecorationFills) style.textDecorationFills = copyFills(style.textDecorationFills)
  if (style.fontVariations) style.fontVariations = copyItems(style.fontVariations)
  if (style.fontFeatures) style.fontFeatures = copyItems(style.fontFeatures)
  return { ...run, style }
}

export function copyStyleRuns(runs: readonly StyleRun[]): StyleRun[] {
  return runs.map(copyStyleRun)
}

/** The letters of a text on a path, each with its own outline. */
export function copyDerivedGlyphs(glyphs: DerivedTextGlyph[] | null): DerivedTextGlyph[] | null {
  if (!glyphs) return null
  return glyphs.map((glyph) => ({ ...glyph, commandsBlob: Uint8Array.from(glyph.commandsBlob) }))
}

/** A path with another outline. It keeps its paints, but not the shared style they came from. */
function withOutline({ windingRule, fills }: GeometryPath, commandsBlob: Uint8Array): GeometryPath {
  const path: GeometryPath = { windingRule, commandsBlob }
  if (fills) path.fills = copyFills(fills)
  return path
}

export function copyGeometryPaths(paths: readonly GeometryPath[]): GeometryPath[] {
  return paths.map((path) => withOutline(path, path.commandsBlob.slice()))
}

/**
 * An outline with each point (x, y) moved to (m00·x + m01·y + tx, m10·x + m11·y + ty). Whatever
 * follows a command that is cut off or unknown stays as it was, since it could be anything.
 */
export function transformGeometryBlob(
  blob: Uint8Array,
  ...[m00, m01, m10, m11, tx = 0, ty = 0]: AffineNumbers
): Uint8Array {
  const moved = blob.slice()
  const numbers = new DataView(moved.buffer, moved.byteOffset, moved.byteLength)
  let at = 0
  while (at < moved.length) {
    const points = geometryCommandCoordCount(moved[at++])
    if (points === null) break
    for (const end = at + points * 8; at < end; at += 8) {
      if (at + 8 > moved.length) return moved
      const x = numbers.getFloat32(at, true)
      const y = numbers.getFloat32(at + 4, true)
      numbers.setFloat32(at, m00 * x + m01 * y + tx, true)
      numbers.setFloat32(at + 4, m10 * x + m11 * y + ty, true)
    }
  }
  return moved
}

/** A map's numbers row by row, but for its translation, which comes last and can be left out. */
type AffineNumbers = [m00: number, m01: number, m10: number, m11: number, tx?: number, ty?: number]

export function transformGeometryPaths(
  paths: readonly GeometryPath[],
  ...map: AffineNumbers
): GeometryPath[] {
  return paths.map((path) => withOutline(path, transformGeometryBlob(path.commandsBlob, ...map)))
}

/** The paths scaled on each axis. They are copies even when nothing scales. */
export function scaleGeometryPaths(
  paths: readonly GeometryPath[],
  x: number,
  y: number
): GeometryPath[] {
  return x === 1 && y === 1 ? copyGeometryPaths(paths) : transformGeometryPaths(paths, x, 0, 0, y)
}

export function copyVectorRegion({ windingRule, loops, fills }: VectorRegion): VectorRegion {
  const region: VectorRegion = { windingRule, loops: loops.map((loop) => Array.from(loop)) }
  if (fills) region.fills = copyFills(fills)
  return region
}

/** Copies a network. A copy of a reactive one is plain. */
export function cloneVectorNetwork(network: VectorNetwork): VectorNetwork {
  return {
    vertices: copyItems(network.vertices),
    segments: network.segments.map((segment) => copyWith(segment, ['tangentStart', 'tangentEnd'])),
    regions: network.regions.map(copyVectorRegion)
  }
}

/**
 * How a layer is copied. `deep` shares nothing with the original. `fig-import` shares every list,
 * which nothing edits in place, since a file can open with a hundred thousand such copies.
 */
export type NodeCloneMode = 'deep' | 'fig-import'

type FieldCopier = (from: SceneNode, to: Partial<SceneNode>) => void

function copying<F extends keyof SceneNode>(
  field: F,
  copy: (value: SceneNode[F]) => SceneNode[F]
): FieldCopier {
  return (from, to) => {
    if (from[field] === undefined) Reflect.deleteProperty(to, field)
    else to[field] = copy(from[field])
  }
}

const copyRecord = <T extends object>(record: T): T => ({ ...record })
/** For what few layers have, since a clone costs a lot even of nothing. */
function copyRare<T>(value: T): T {
  if (value === null) return value
  return Array.isArray(value) && value.length === 0 ? ([] as T) : structuredClone(value)
}
const copyOptional = <T extends object>(value: T | null): T | null => value && { ...value }

/** The fields that hold a record or a map, which are written to one entry at a time. */
const COPY_RECORDS: readonly FieldCopier[] = [
  copying('style', copyRecord),
  copying('boundVariables', copyRecord),
  copying('variableBindingScales', copyRecord),
  copying('variableAssignmentScales', copyRecord),
  copying('variableModes', copyRecord),
  copying('componentPropertyAssignments', copyRecord),
  copying('componentPropertyValues', copyRecord),
  copying('instanceOverrides', cloneInstanceOverrideState)
]

/** How to copy each field that holds more than a plain value: a new one needs its line here. */
const COPY_DEEP: readonly FieldCopier[] = [
  ...COPY_RECORDS,
  // Paint
  copying('fills', copyFills),
  copying('strokes', copyStrokes),
  copying('effects', copyEffects),
  copying('dashPattern', (dashes) => Array.from(dashes)),
  copying('strokeWidthProfile', copyItems),
  copying('strokeBrush', copyOptional),
  copying('shader', copyRare),
  // Text
  copying('styleRuns', copyStyleRuns),
  copying('fontVariations', copyItems),
  copying('fontFeatures', copyItems),
  copying('listLines', copyItems),
  copying('textDecorationFills', copyFills),
  copying('textPicture', (picture) => picture && Uint8Array.from(picture)),
  copying('derivedTextGlyphs', copyDerivedGlyphs),
  copying('textPathData', copyRare),
  copying('textPathBox', copyOptional),
  // Shape
  copying('arcData', copyOptional),
  copying('fillGeometry', copyGeometryPaths),
  copying('strokeGeometry', copyGeometryPaths),
  copying('vectorNetwork', (network) => network && cloneVectorNetwork(network)),
  // Layout
  copying('derivedLayout', copyOptional),
  copying('gridTemplateColumns', copyItems),
  copying('gridTemplateRows', copyItems),
  copying('gridPosition', copyOptional),
  copying('layoutGrids', copyLayoutGrids),
  copying('guides', copyItems),
  // Components
  copying('componentPropertyDefinitions', (definitions) =>
    definitions.map((definition) =>
      copyWith(definition, ['variantOptions', 'preferredValues', 'slotSettings'])
    )
  ),
  copying('componentPropertyReferences', copyItems),
  copying('symbolLinks', copyItems),
  copying('variantPropSpecs', copyItems),
  // HTML
  copying('htmlClasses', (names) => Array.from(names)),
  copying('keptHTML', copyItems),
  copying('written', copyOptional),
  copying('cssClasses', copyRare),
  // Around the design
  copying('pluginData', copyItems),
  copying('pluginRelaunchData', copyItems),
  copying('exportSettings', copyItems),
  copying('devResources', copyItems),
  copying('comments', copyRare),
  copying('frameReviews', copyRare),
  copying('annotationCategories', copyRare),
  copying('projectMemory', copyRare)
]

/**
 * The fields to create a copy of a layer with; its place in the tree is left to the caller. A
 * copy that follows `componentId`, or is taken as a file opens, does not come from Figma itself,
 * so it leaves behind the layer's record there, which can take megabytes.
 */
export function cloneNodeProps(
  node: SceneNode,
  componentId: string | null,
  mode: NodeCloneMode = 'deep'
): Partial<SceneNode> {
  const { id: _id, parentId: _parentId, childIds: _childIds, ...props } = node
  const isDeep = mode === 'deep'
  for (const copy of isDeep ? COPY_DEEP : COPY_RECORDS) copy(node, props)
  if (isDeep) Object.assign(props, copyPrototypeFields(node))
  if (componentId !== null) props.componentId = componentId
  props.source =
    isDeep && componentId === null ? structuredClone(node.source) : createDefaultSourceMetadata()
  return props
}
