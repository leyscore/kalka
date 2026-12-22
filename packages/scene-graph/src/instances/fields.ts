import { without } from 'es-toolkit/array'

import { CORNER_FIELDS, PAINT_FIELDS, STROKE_FIELDS } from '../fields/appearance'
import { SIZE_FIELDS, TRANSFORM_FIELDS } from '../fields/geometry'
import { AUTO_LAYOUT_FIELDS, SIZE_CONSTRAINT_FIELDS } from '../fields/layout'
import { TEXT_STYLE_FIELDS } from '../fields/text'
import type { SceneNode } from '../types'

type Fields = readonly (keyof SceneNode)[]

/** What a text in an instance takes from its component's, unless the instance changes it. */
export const INSTANCE_SYNC_TEXT_PROPS = [
  'name',
  'text',
  'styleRuns',
  'listLines',
  'textDirection',
  'textAutoResize',
  'textTruncation',
  'maxLines',
  'leadingTrim',
  ...TEXT_STYLE_FIELDS
] as const satisfies Fields

/** Fields about the characters of a text: an instance that changes the text has its own. */
export const INSTANCE_SYNC_FIELD_OWNERS: Readonly<Partial<Record<string, string>>> = {
  styleRuns: 'text',
  listLines: 'text'
}

/** What an instance, like any layer in it, takes from its component unless it changes it. */
export const INSTANCE_SYNC_PROPS: (keyof SceneNode)[] = [
  ...SIZE_FIELDS,
  ...SIZE_CONSTRAINT_FIELDS,
  ...PAINT_FIELDS,
  ...STROKE_FIELDS,
  ...CORNER_FIELDS,
  // Figma has no override for how wrapped lines are spread, so it is followed, below.
  ...without(AUTO_LAYOUT_FIELDS, 'counterAxisAlignContent'),
  'gridPosition',
  'gridChildHorizontalAlign',
  'layoutGrids',
  'itemReverseZIndex',
  'clipsContent',
  'shader',
  'htmlTag',
  'htmlClasses',
  // An interactive component: an instance does what the variant it shows does.
  'reactions',
  'overflowDirection',
  'scrollBehavior',
  'boundVariables',
  'variableModes',
  // The shared styles in use, beside the values that they give.
  'fillStyleId',
  'strokeStyleId',
  'textStyleId',
  'effectStyleId',
  'gridStyleId'
]

/** What a layer in an instance takes too, but not the instance, which has a place of its own. */
export const INSTANCE_SYNC_CHILD_PROPS = [
  'layoutGrow',
  'layoutAlignSelf',
  'locked'
] as const satisfies Fields

/**
 * What a layer in an instance always takes from its component's: its place and its shape. Figma
 * lets no instance change these ("This property cannot be overridden in an instance"). In an auto
 * layout, the place comes from the layout.
 */
export const INSTANCE_FOLLOWED_FIELDS = [
  ...TRANSFORM_FIELDS,
  'horizontalConstraint',
  'verticalConstraint',
  'layoutPositioning',
  'counterAxisAlignContent',
  'isMask',
  'maskType',
  'arcData',
  'pointCount',
  'starInnerRadius'
] as const satisfies Fields

/** What an instance can change of a layer in it: an edit of one of these is its override. */
export const INSTANCE_OVERRIDE_FIELDS = [
  ...INSTANCE_SYNC_PROPS,
  ...INSTANCE_SYNC_TEXT_PROPS,
  ...INSTANCE_SYNC_CHILD_PROPS,
  'visible'
] as const

/** All that a layer in an instance takes from its component's. */
export const INSTANCE_SYNC_FIELDS = [
  ...INSTANCE_OVERRIDE_FIELDS,
  ...INSTANCE_FOLLOWED_FIELDS
] as const
