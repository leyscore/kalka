import type { SceneNode } from '../'
import { CORNER_FIELDS, STROKE_FIELDS } from '../fields/appearance'
import { SIZE_FIELDS, TRANSFORM_FIELDS } from '../fields/geometry'
import { AUTO_LAYOUT_FIELDS, SIZE_CONSTRAINT_FIELDS } from '../fields/layout'
import { TEXT_STYLE_FIELDS } from '../fields/text'

/** The fields behind each family of properties; `order` is a move and `other` is the rest. */
const GROUPED_FIELDS = {
  name: ['name'],
  order: [],
  position: TRANSFORM_FIELDS,
  size: [...SIZE_FIELDS, ...SIZE_CONSTRAINT_FIELDS],
  fill: ['fills'],
  stroke: ['strokes', ...STROKE_FIELDS],
  effects: ['effects'],
  opacity: ['opacity', 'blendMode'],
  corners: CORNER_FIELDS,
  text: ['text', 'styleRuns', ...TEXT_STYLE_FIELDS],
  layout: [...AUTO_LAYOUT_FIELDS, 'layoutPositioning', 'layoutGrow', 'layoutAlignSelf'],
  visibility: ['visible', 'locked'],
  css: ['style'],
  other: []
} as const satisfies Record<string, readonly (keyof SceneNode)[]>

export type LayerPropertyGroup = keyof typeof GROUPED_FIELDS

/** Families of properties a change names, in the order a list shows them. */
export const LAYER_PROPERTY_GROUPS = Object.keys(GROUPED_FIELDS) as LayerPropertyGroup[]

const groupByField: ReadonlyMap<string, LayerPropertyGroup> = new Map(
  LAYER_PROPERTY_GROUPS.flatMap((family) =>
    GROUPED_FIELDS[family].map((field) => [field, family] as const)
  )
)

/** The family a field belongs to. */
export function layerFieldGroup(field: string): LayerPropertyGroup {
  return groupByField.get(field) ?? 'other'
}

/** The families the fields belong to; CSS counts only when no field explains it. */
export function layerPropertyGroups(
  fields: readonly string[],
  moved = false
): LayerPropertyGroup[] {
  const families = new Set(fields.map(layerFieldGroup))
  if (moved) families.add('order')
  if (families.size > 1) families.delete('css')
  return LAYER_PROPERTY_GROUPS.filter((family) => families.has(family))
}
