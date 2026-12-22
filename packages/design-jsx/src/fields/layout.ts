import type { GridTrack, LayoutMode, SceneNode } from '@kalka/scene-graph'
import { parseCSSGridTracks } from '@kalka/scene-graph/css'

import { designJSXProp } from '../schema'
import {
  all,
  asGiven,
  asWord,
  numeric,
  toggle,
  translate,
  type Fields,
  type Props,
  type Vocabulary
} from './rules'

const PLACES = { start: 'MIN', center: 'CENTER', end: 'MAX' } as const
const ALONG: Vocabulary<SceneNode['primaryAxisAlign']> = { ...PLACES, between: 'SPACE_BETWEEN' }
const ACROSS: Vocabulary<SceneNode['counterAxisAlign']> = {
  ...PLACES,
  stretch: 'STRETCH',
  baseline: 'BASELINE'
}
const IN_CELL: Vocabulary<'MIN' | 'CENTER' | 'MAX'> = PLACES
const DIRECTIONS: Vocabulary<SceneNode['textDirection']> = { ltr: 'LTR', rtl: 'RTL' }

/** A reading direction; a word that is neither way leaves it to the content. */
export function readDirection(value: unknown): SceneNode['textDirection'] | undefined {
  return typeof value === 'string' ? (translate(DIRECTIONS, value) ?? 'AUTO') : undefined
}

// Shorthands before the longhands that override them.
const padding = all(
  numeric('p', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'),
  asGiven('px', 'paddingLeft', 'paddingRight'),
  asGiven('py', 'paddingTop', 'paddingBottom'),
  asGiven('pt', 'paddingTop'),
  asGiven('pr', 'paddingRight'),
  asGiven('pb', 'paddingBottom'),
  asGiven('pl', 'paddingLeft')
)

const stacking = all(
  toggle('reverseZIndex', 'itemReverseZIndex'),
  toggle('strokesInLayout', 'strokesIncludedInLayout')
)
const wrapping = asGiven('rowGap', 'counterAxisSpacing')
const spacing = asGiven('gap', 'itemSpacing')
const growth = asGiven('grow', 'layoutGrow')

// `gap` is last because in a grid it wins over the gaps of each axis.
const gridGaps = all(
  numeric('columnGap', 'gridColumnGap'),
  numeric('rowGap', 'gridRowGap'),
  numeric('gap', 'gridColumnGap', 'gridRowGap')
)

/** Tracks as CSS writes them, or a number of equal ones. */
function readTracks(value: unknown): GridTrack[] | undefined {
  if (typeof value === 'string') return parseCSSGridTracks(value)
  if (typeof value !== 'number') return undefined
  return Array.from({ length: value }, (): GridTrack => ({ sizing: 'FR', value: 1 }))
}

function gridFields(props: Props, fields: Fields): void {
  fields.layoutMode = 'GRID'
  const columns = readTracks(props.columns)
  const rows = readTracks(props.rows)
  if (columns) fields.gridTemplateColumns = columns
  if (rows) fields.gridTemplateRows = rows
  gridGaps(props, fields)
  // Without rows or a height the content decides, starting from nothing.
  if (props.rows === undefined && typeof designJSXProp(props, 'h') !== 'number') fields.height = 0
}

function gridCellFields(props: Props, fields: Fields): void {
  const column = designJSXProp(props, 'colStart') as number | undefined
  const row = designJSXProp(props, 'rowStart') as number | undefined
  if (column !== undefined || row !== undefined) {
    const { colSpan, rowSpan } = props as { colSpan?: number; rowSpan?: number }
    fields.gridPosition = {
      column: column ?? 0,
      row: row ?? 0,
      columnSpan: colSpan ?? 1,
      rowSpan: rowSpan ?? 1
    }
  }
  const across = IN_CELL[asWord(props.justifySelf)]
  const down = props.alignSelf === 'stretch' ? 'STRETCH' : IN_CELL[asWord(props.alignSelf)]
  if (across) fields.gridChildHorizontalAlign = across
  if (down) fields.layoutAlignSelf = down
}

/** Properties that only make sense on a frame that lays out its children. */
const LAYOUT_HINTS =
  'p padding px py pt pr pb pl justify justifyContent items align alignItems'.split(' ')

function isStack(props: Props, isText: boolean): boolean {
  if (props.flex !== undefined) return true
  return !isText && LAYOUT_HINTS.some((prop) => props[prop] !== undefined)
}

function stackFields(props: Props, fields: Fields): void {
  const isRow = !['col', 'column'].includes(asWord(props.flex ?? 'col'))
  const sizing = (prop: string) =>
    typeof designJSXProp(props, prop) === 'number' ? 'FIXED' : 'HUG'
  fields.layoutMode = isRow ? 'HORIZONTAL' : 'VERTICAL'
  fields.primaryAxisSizing = sizing(isRow ? 'w' : 'h')
  fields.counterAxisSizing = sizing(isRow ? 'h' : 'w')
}

function alignmentFields(props: Props, fields: Fields): void {
  const along = designJSXProp(props, 'justify')
  const across = designJSXProp(props, 'items')
  if (along) fields.primaryAxisAlign = ALONG[asWord(along)] ?? 'MIN'
  if (across) fields.counterAxisAlign = ACROSS[asWord(across)] ?? 'MIN'
}

/** How a layer lays out its children, and its own place in the layout it is in. */
export function layoutFields(
  props: Props,
  fields: Fields,
  isText: boolean,
  parentLayout: LayoutMode
): void {
  stacking(props, fields)
  if (props.grid) {
    gridFields(props, fields)
  } else {
    if (parentLayout === 'GRID') gridCellFields(props, fields)
    if (isStack(props, isText)) stackFields(props, fields)
    // On a text layer `dir` is the direction of the text.
    const direction = readDirection(props.flow ?? (isText ? undefined : props.dir))
    if (direction) fields.layoutDirection = direction
    spacing(props, fields)
    if (props.wrap) {
      fields.layoutWrap = 'WRAP'
      wrapping(props, fields)
    }
    alignmentFields(props, fields)
  }
  padding(props, fields)
  growth(props, fields)
}
