import type { NodeChange } from '@kalka/kiwi/fig/codec'

import {
  createTextStyleLookup,
  referencedStyle,
  textStyleValues,
  type StyleChangeMap
} from './lookup'

type AssetIds = ReadonlyMap<string, string>

/** Where a record names a style of each kind, and the field that kind of style fills in on it. */
const FIELD_STYLES = {
  fill: ['styleIdForFill', 'FILL', 'fillPaints', 'fillPaints'],
  stroke: ['styleIdForStrokeFill', 'FILL', 'fillPaints', 'strokePaints'],
  effect: ['styleIdForEffect', 'EFFECT', 'effects', 'effects'],
  grid: ['styleIdForGrid', 'GRID', 'layoutGrids', 'layoutGrids']
} as const

function applyFieldStyle(
  kind: keyof typeof FIELD_STYLES,
  styles: StyleChangeMap,
  record: NodeChange,
  assetRefs?: AssetIds
): void {
  const [reference, type, from, to] = FIELD_STYLES[kind]
  const style = referencedStyle(styles, record[reference], assetRefs)
  if (style?.styleType === type && style[from]) Object.assign(record, { [to]: style[from] })
}

/** Gives a record the fields of the styles it names. */
export function applyStyleRefsToFields(
  styles: StyleChangeMap,
  record: NodeChange,
  assetRefs?: AssetIds
): void {
  for (const kind of ['fill', 'stroke', 'effect', 'grid'] as const)
    applyFieldStyle(kind, styles, record, assetRefs)
  const textStyle = createTextStyleLookup(styles, assetRefs)(record.styleIdForText)
  if (textStyle) Object.assign(record, textStyleValues(textStyle))
}

/**
 * Gives a record the fields of the styles it names, and its text's ranges the paints of the fill
 * styles they name. A range naming a text style has that style's fields already, and no strokes.
 */
export function applyStyleRefsToRecord(
  styles: StyleChangeMap,
  record: NodeChange,
  assetRefs?: AssetIds
): void {
  applyStyleRefsToFields(styles, record, assetRefs)
  for (const range of record.textData?.styleOverrideTable ?? [])
    applyFieldStyle('fill', styles, range, assetRefs)
}
