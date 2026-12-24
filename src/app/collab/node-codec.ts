import { isEqual } from 'es-toolkit/predicate'
import * as v from 'valibot'

import {
  deserializeInstanceOverrideState,
  serializeInstanceOverrideState,
  type Fill,
  type GeometryPath,
  type SceneNode,
  type SourceMetadata
} from '@kalka/scene-graph'
import { copyFills } from '@kalka/scene-graph/copy'
import { createDefaultSourceMetadata } from '@kalka/scene-graph/node-defaults'

import { ORDER_KEY_FIELD, PAGE_FIELD, PARENTS_FIELD } from '@/app/collab/shared-tree/fields'

/** A cache each peer renders for itself. */
const TEXT_PICTURE = 'textPicture'
/**
 * Fields that are not a layer's own: the cache, and its place in the tree, which is shared as
 * parent entries, order keys and pages (`shared-tree/fields.ts`).
 */
const NOT_OWN_FIELDS = new Set<string>([
  TEXT_PICTURE,
  'parentId',
  'childIds',
  PARENTS_FIELD,
  ORDER_KEY_FIELD,
  PAGE_FIELD
])

/** A layer's map in the shared document, as far as its fields go. */
interface FieldMap {
  get(field: string): unknown
  has(field: string): boolean
  set(field: string, value: unknown): void
  delete(field: string): void
}

/** A value no longer tied to the layer it came from; most fields are plain and need no copy. */
function detached<T>(value: T): T {
  return typeof value === 'object' && value !== null ? structuredClone(value) : value
}

/**
 * Writes the fields of a layer that differ from what the room has. A field is copied only when
 * it is written: a layer has close to two hundred, and an edit changes one or two.
 *
 * Yjs stores plain JSON, so instance overrides, which are maps, go as their entries. Written as
 * maps they reached the other peers as empty objects.
 */
export function syncEncodedNodeToYMap(node: SceneNode, layer: FieldMap): void {
  if (layer.has(TEXT_PICTURE)) layer.delete(TEXT_PICTURE)
  for (const [field, own] of Object.entries(node)) {
    if (NOT_OWN_FIELDS.has(field)) continue
    const value: unknown =
      field === 'instanceOverrides' ? serializeInstanceOverrideState(node.instanceOverrides) : own
    if (!isEqual(layer.get(field), value)) layer.set(field, detached(value))
  }
}

/** The fields a layer's map holds, checked where a malformed one would break the document. */
export function decodeNodeFromYjs(layer: {
  entries(): IterableIterator<[string, unknown]>
}): Partial<SceneNode> {
  const fields: Record<string, unknown> = {}
  for (const [field, value] of layer.entries()) {
    if (NOT_OWN_FIELDS.has(field)) continue
    fields[field] = FIELD_READERS.get(field)?.(value) ?? detached(value)
  }
  fields.source ??= createDefaultSourceMetadata()
  fields[TEXT_PICTURE] = null
  return fields as Partial<SceneNode>
}

/** The fields whose shape is checked, or converted back from how the room stores them. */
const FIELD_READERS = new Map<string, (value: unknown) => unknown>([
  ['source', readSource],
  // Rooms older than the serialized form hold an empty object, which reads as no overrides.
  ['instanceOverrides', (value) => deserializeInstanceOverrideState(detached(value))],
  ['fillGeometry', readGeometry],
  ['strokeGeometry', readGeometry]
])

type JSONRecord = Record<string, unknown>

const recordSchema = v.custom<JSONRecord>(
  (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
)
const listSchema = v.fallback(v.array(v.unknown()), [])
const finiteSchema = v.pipe(v.number(), v.finite())
const textOrNull = v.fallback(v.nullable(v.string()), null)
const numberOrNull = v.fallback(v.nullable(finiteSchema), null)
const vectorSchema = v.object({ x: finiteSchema, y: finiteSchema })
const matrixSchema = v.object({
  m00: finiteSchema,
  m01: finiteSchema,
  m02: finiteSchema,
  m10: finiteSchema,
  m11: finiteSchema,
  m12: finiteSchema
})

const figSourceSchema = v.object({
  rawSize: v.fallback(v.nullable(vectorSchema), null),
  rawTransform: v.fallback(v.nullable(matrixSchema), null),
  rawNodeFields: v.fallback(recordSchema, {}),
  layout: v.fallback(v.nullable(recordSchema), null),
  symbolOverrides: listSchema,
  componentPropAssignments: listSchema,
  derivedSymbolData: listSchema,
  derivedSymbolDataLayoutVersion: numberOrNull,
  uniformScaleFactor: numberOrNull
})
const sourceSchema = v.object({
  format: v.fallback(v.nullable(v.literal('fig')), null),
  id: textOrNull,
  orderKey: textOrNull,
  editedFields: v.pipe(
    listSchema,
    v.transform((fields) => fields.filter((field) => typeof field === 'string'))
  ),
  fig: v.fallback(figSourceSchema, () => createDefaultSourceMetadata().fig)
})

/** Where a layer came from; each part that is not what it should be reads as absent. */
function readSource(value: unknown): SourceMetadata {
  const source = v.safeParse(sourceSchema, value)
  if (!source.success) return createDefaultSourceMetadata()
  return structuredClone(source.output) as SourceMetadata
}

const colorSchema = v.looseObject({
  r: finiteSchema,
  g: finiteSchema,
  b: finiteSchema,
  a: finiteSchema
})
const fillSchema = v.looseObject({
  type: v.picklist<Fill['type'][]>([
    'SOLID',
    ...(['LINEAR', 'RADIAL', 'ANGULAR', 'DIAMOND'] as const).map(
      (shape) => `GRADIENT_${shape}` as const
    ),
    ...(['IMAGE', 'VIDEO', 'PATTERN', 'NOISE', 'CUSTOM'] as const)
  ]),
  color: colorSchema,
  opacity: finiteSchema,
  visible: v.boolean(),
  gradientStops: v.optional(v.array(v.looseObject({ position: finiteSchema, color: colorSchema }))),
  gradientTransform: v.optional(matrixSchema),
  imageTransform: v.optional(matrixSchema),
  patternSpacing: v.optional(vectorSchema),
  noiseSize: v.optional(vectorSchema)
})
const isFill = (value: unknown): value is Fill => v.is(fillSchema, value)

const pathSchema = v.object({
  windingRule: v.fallback(v.picklist(['NONZERO', 'EVENODD']), 'NONZERO'),
  commandsBlob: v.instance(Uint8Array),
  fills: listSchema,
  fillStyleId: v.fallback(v.optional(v.string()), undefined)
})

/** A layer's outlines, without the paths that have no commands to draw. */
function readGeometry(value: unknown): GeometryPath[] {
  return v.parse(listSchema, value).flatMap((item) => {
    const path = v.safeParse(pathSchema, item)
    if (!path.success) return []
    const { windingRule, commandsBlob, fillStyleId } = path.output
    const fills = path.output.fills.filter(isFill)
    return {
      windingRule,
      commandsBlob: new Uint8Array(commandsBlob),
      ...(fills.length > 0 && { fills: copyFills(structuredClone(fills)) }),
      ...(fillStyleId !== undefined && { fillStyleId })
    }
  })
}
