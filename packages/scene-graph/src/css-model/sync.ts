import { isEmptyObject, uniq } from 'es-toolkit'

import { createDefaultNode } from '../node-defaults'
import type { CSSDeclarations, SceneNode } from '../types'
import {
  BOX_PROPERTIES,
  propertiesFor,
  readLayerStyle,
  TEXT_PROPERTIES,
  writeLayerStyle
} from './table'
import type { PropertyFamily } from './types'

const FAMILIES: readonly PropertyFamily[] = uniq([...BOX_PROPERTIES, ...TEXT_PROPERTIES])

/** Every field the table writes CSS from: a change to one of them changes the layer's CSS. */
export const STYLE_FIELDS: ReadonlySet<string> = new Set(
  FAMILIES.flatMap((family) => family.fields)
)

/** Fields layout measures for a layer whose CSS leaves them open, such as a size that hugs. */
const MEASURED_FIELDS = [
  'x',
  'y',
  'width',
  'height'
] as const satisfies readonly (keyof SceneNode)[]
const MEASURED_BY: Record<(typeof MEASURED_FIELDS)[number], readonly string[]> = {
  x: ['left', 'right'],
  y: ['top', 'bottom'],
  // Insets on both sides size a layer stretched in auto layout (`readPinnedAxis`).
  width: ['width', 'aspect-ratio', 'right'],
  height: ['height', 'aspect-ratio', 'bottom']
}
/**
 * Fields CSS never sets: what the layer is and holds rather than how it looks, how much its corners
 * are smoothed, which only the shape they are drawn with shows, and constraints,
 * which only the insets of a layer absolutely positioned in auto layout give: a free layer keeps
 * its own.
 */
const KEPT_FIELDS = new Set<string>([
  'type',
  'childIds',
  'text',
  'cornerSmoothing',
  'horizontalConstraint',
  'verticalConstraint'
])

/** The CSS properties that the families written from `fields` own, among `families`. */
function propertiesWrittenFrom(
  fields: ReadonlySet<string>,
  families: readonly PropertyFamily[] = FAMILIES
): Set<string> {
  return new Set(
    families
      .filter((family) => family.fields.some((field) => fields.has(field)))
      .flatMap((family) => family.properties)
  )
}

const literal = (_field: string, value: string) => value

/** Shorthands that do not cover every property named after them. */
const SHORTHAND_LONGHANDS: Partial<Record<string, readonly string[]>> = {
  flex: ['flex-grow', 'flex-shrink', 'flex-basis']
}

/**
 * Whether a shorthand sets one of the properties: `background` sets `background-color`, so a
 * fill written as `background-color` must not be painted over by the `background` an imported
 * page wrote.
 */
function setsAnyOf(shorthand: string, properties: ReadonlySet<string>): boolean {
  const longhands = SHORTHAND_LONGHANDS[shorthand]
  if (longhands) return longhands.some((longhand) => properties.has(longhand))
  const prefix = `${shorthand}-`
  for (const property of properties) if (property.startsWith(prefix)) return true
  return false
}

/**
 * A layer's whole CSS: what the table writes from its fields and parent, literal values in
 * export order, then the declarations of its `style`, which the fields do not give.
 */
export function layerCSS(node: SceneNode, parent: SceneNode | undefined): CSSDeclarations {
  return { ...writeLayerStyle(node, { parent, css: literal }), ...node.style }
}

/** Whether a family writes a layer's paint, which CSS written as is fits to any size itself. */
const isPaint = ({ fields }: PropertyFamily) => fields.includes('fills')

/** The families of a layer whose own declarations give way once `fields` changed. */
function familiesGivingWay(node: SceneNode, fields: ReadonlySet<string>) {
  const own = propertiesFor(node)
  const resized = [...fields].every((field) => field === 'width' || field === 'height')
  return resized ? own.filter((family) => !isPaint(family)) : own
}

/**
 * The layer's `style` once fields changed: the declarations of the families written from those
 * fields give way to them; the others stay as written, such as the `color` a frame gives the
 * texts in it. Null when nothing gives way.
 */
export function styleAfterFieldChanges(
  node: SceneNode,
  fields: Iterable<string>
): CSSDeclarations | null {
  // Most layers keep no CSS of their own; a gesture runs this every frame.
  if (isEmptyObject(node.style)) return null
  const changed = new Set(fields)
  const replaced = propertiesWrittenFrom(changed, familiesGivingWay(node, changed))
  const kept = Object.entries(node.style).filter(
    ([property]) => !replaced.has(property) && !setsAnyOf(property, replaced)
  )
  return kept.length === Object.keys(node.style).length ? null : Object.fromEntries(kept)
}

/**
 * The fields a layer's CSS gives, as changes to the layer: each mapped field read from the
 * declarations, those they leave unset back to their defaults, and the measured position and
 * size kept where the CSS leaves them to layout.
 */
export function fieldsFromStyle(
  node: SceneNode,
  parent: SceneNode | undefined,
  declarations: CSSDeclarations
): Partial<SceneNode> {
  const defaults = createDefaultNode(() => node.id, node.type)
  const draft = structuredClone(node)
  const fields = new Set(propertiesFor(node).flatMap((family) => family.fields))
  for (const field of fields) {
    if (KEPT_FIELDS.has(field) || field in MEASURED_BY) continue
    Reflect.set(draft, field, structuredClone(Reflect.get(defaults, field)))
  }
  readLayerStyle(draft, declarations, { projected: { parent } })
  for (const field of MEASURED_FIELDS)
    if (!MEASURED_BY[field].some((property) => property in declarations)) draft[field] = node[field]

  const changes: Partial<SceneNode> = {}
  for (const field of fields) {
    const value = Reflect.get(draft, field)
    if (JSON.stringify(value) !== JSON.stringify(Reflect.get(node, field)))
      Reflect.set(changes, field, value)
  }
  return changes
}

/**
 * The fields of the families that own any of `properties`: what reading those declarations can
 * change, and nothing else.
 */
export function fieldsOwning(properties: Iterable<string>): Set<string> {
  const owned = new Set(properties)
  return new Set(
    FAMILIES.filter((family) => family.properties.some((property) => owned.has(property))).flatMap(
      (family) => family.fields
    )
  )
}

/** The fields of the families written from any of `fields`. */
export function familyFields(fields: Iterable<string>): Set<string> {
  return fieldsOwning(propertiesWrittenFrom(new Set(fields)))
}

/**
 * Writing a layer's whole CSS: the fields its declarations give, and as `style` the
 * declarations the fields cannot write back as written, such as `width: 50%`, `padding: 1rem`
 * or `cursor: pointer`.
 */
export function cssWrite(
  node: SceneNode,
  parent: SceneNode | undefined,
  declarations: CSSDeclarations
): Partial<SceneNode> {
  const fields = fieldsFromStyle(node, parent, declarations)
  const written = writeLayerStyle({ ...node, ...fields }, { parent, css: literal })
  // The shape of smoothed corners follows the fields; passed back as it was, it is no choice.
  const { 'border-shape': shape } =
    'border-shape' in declarations ? writeLayerStyle(node, { parent, css: literal }) : {}
  const style: CSSDeclarations = {}
  for (const [property, value] of Object.entries(declarations)) {
    if (property === 'border-shape' && value === shape) continue
    if (written[property] !== value) style[property] = value
  }
  return { ...fields, style }
}

/** Sizes that a page without a reset counts without padding and borders, as layers never do. */
const BOX_SIZE = /^(?:(?:min|max)-)?(?:width|height)$/

/**
 * The declarations that turn the CSS of `before` into that of `after`, for a layer whose element
 * other rules may style too: a property that is gone is set back to its initial value, not only
 * left out. `oldParent` is where the layer was, for one that went elsewhere.
 */
export function styleEdits(
  before: SceneNode,
  after: SceneNode,
  parent: SceneNode | undefined,
  oldParent = parent
): CSSDeclarations {
  const from = layerCSS(before, oldParent)
  const to = layerCSS(after, parent)
  const edits: CSSDeclarations = {}
  for (const property of Object.keys(from)) if (!(property in to)) edits[property] = 'initial'
  const reset = Object.keys(edits)
  for (const [property, value] of Object.entries(to)) {
    // A shorthand set back takes along what it sets, which has to be said again after it.
    const undone = reset.some((shorthand) => setsAnyOf(shorthand, new Set([property])))
    if (from[property] !== value || undone) edits[property] = value
  }
  if (Object.keys(edits).some((property) => BOX_SIZE.test(property)))
    edits['box-sizing'] = 'border-box'
  return edits
}
