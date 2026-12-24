import type {
  AxisSizingMode,
  ConstraintType,
  LayoutAlign,
  LayoutAlignSelf,
  LayoutCounterAlign,
  LayoutMode,
  NodeType,
  SceneNode,
  SharedStyleType
} from '@kalka/scene-graph'

/**
 * Reads one of Figma's named values: `same` are those Kalka calls the same, `renamed` the others
 * it knows. Any other value, or none, reads as `otherwise`.
 */
function named<T extends string, F extends T | null>(
  otherwise: F,
  same: readonly T[],
  renamed: Readonly<Record<string, T>> = {}
): (saved: unknown) => T | F {
  const known = new Map<unknown, T>([
    ...same.map((name) => [name, name] as const),
    ...Object.entries(renamed)
  ])
  return (saved) => known.get(saved) ?? otherwise
}

/** What a record is: a layer, or one of the two kinds of records no layer is made from. */
export type RecordType = NodeType | 'DOCUMENT' | 'VARIABLE'

/** A text on a path is a text whose path is kept beside it, for drawing and editing. */
export const recordType = named<RecordType, RecordType>(
  'RECTANGLE',
  [
    'DOCUMENT',
    'VARIABLE',
    'CANVAS',
    'SECTION',
    'FRAME',
    'GROUP',
    'COMPONENT',
    'COMPONENT_SET',
    'INSTANCE',
    'TEXT',
    'VECTOR',
    'ROUNDED_RECTANGLE',
    'ELLIPSE',
    'LINE',
    'STAR',
    'BOOLEAN_OPERATION',
    'CONNECTOR',
    'SHAPE_WITH_TEXT'
  ],
  { REGULAR_POLYGON: 'POLYGON', SYMBOL: 'COMPONENT', TEXT_PATH: 'TEXT' }
)

export const booleanOperation = named<
  NonNullable<SceneNode['booleanOperation']>,
  NonNullable<SceneNode['booleanOperation']>
>('UNION', ['SUBTRACT', 'INTERSECT', 'EXCLUDE'], { XOR: 'EXCLUDE' })

export const layoutMode = named<LayoutMode, LayoutMode>('NONE', ['HORIZONTAL', 'VERTICAL', 'GRID'])

export const axisSizing = named<AxisSizingMode, AxisSizingMode>('FIXED', [], {
  RESIZE_TO_FIT: 'HUG',
  RESIZE_TO_FIT_WITH_IMPLICIT_SIZE: 'HUG'
})

export const primaryAlign = named<LayoutAlign, LayoutAlign>(
  'MIN',
  ['CENTER', 'MAX', 'SPACE_BETWEEN'],
  { SPACE_EVENLY: 'SPACE_BETWEEN' }
)

export const counterAlign = named<LayoutCounterAlign, LayoutCounterAlign>('MIN', [
  'CENTER',
  'MAX',
  'STRETCH',
  'BASELINE'
])

export const alignSelf = named<LayoutAlignSelf, LayoutAlignSelf>('AUTO', [
  'MIN',
  'CENTER',
  'MAX',
  'STRETCH',
  'BASELINE'
])

export const constraint = named<ConstraintType, ConstraintType>('MIN', [
  'CENTER',
  'MAX',
  'STRETCH',
  'SCALE'
])

export const sharedStyleType = named<SharedStyleType, null>(null, [
  'FILL',
  'TEXT',
  'EFFECT',
  'GRID'
])
