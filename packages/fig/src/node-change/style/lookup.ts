import { pickBy } from 'es-toolkit/object'

import type { NodeChange, StyleReference } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

/** What a text style sets. */
export const TEXT_STYLE_FIELDS = [
  'fontName',
  'fontSize',
  'letterSpacing',
  'lineHeight',
  'textCase',
  'textDecoration'
] as const

export type TextStyleField = (typeof TEXT_STYLE_FIELDS)[number]

/** What is read of a style's record. */
export type StyleSource = Pick<
  NodeChange,
  | TextStyleField
  | 'effects'
  | 'fillPaints'
  | 'layoutGrids'
  | 'parameterConsumptionMap'
  | 'styleType'
  | 'type'
  | 'variableConsumptionMap'
>

/** The records of a file by ID, styles among them. */
export type StyleChangeMap = Pick<ReadonlyMap<string, Partial<StyleSource>>, 'get'>

const atVersion = (key: string, version: string) => `${key}@${version}`

/** The IDs of the records that come from a library, by their key, alone and with their version. */
export function assetIdsByKey(records: Iterable<NodeChange>): Map<string, string> {
  const ids = new Map<string, string>()
  for (const { guid, key, version } of records) {
    if (!guid || typeof key !== 'string') continue
    const id = guidToString(guid)
    ids.set(key, id)
    if (typeof version === 'string') ids.set(atVersion(key, version), id)
  }
  return ids
}

/**
 * The style a record names, by its ID in the file or else by its library key. A version the file
 * does not hold gives the one it does.
 */
export function referencedStyle(
  styles: StyleChangeMap,
  reference: StyleReference | undefined,
  assetRefs?: ReadonlyMap<string, string>
): Partial<StyleSource> | undefined {
  if (reference?.guid) return styles.get(guidToString(reference.guid))
  if (!reference?.assetRef || !assetRefs) return undefined
  const { key, version } = reference.assetRef
  const exact = version ? assetRefs.get(atVersion(key, version)) : undefined
  const id = exact ?? assetRefs.get(key)
  return id ? styles.get(id) : undefined
}

/** Finds the text style a reference names; undefined if it names another kind of record. */
export type TextStyleLookup = (
  reference: StyleReference | undefined
) => Partial<StyleSource> | undefined

export function createTextStyleLookup(
  styles: StyleChangeMap,
  assetRefs?: ReadonlyMap<string, string>
): TextStyleLookup {
  return (reference) => {
    const style = referencedStyle(styles, reference, assetRefs)
    const isTextStyle = style?.type === 'TEXT' && style.styleType === 'TEXT'
    return isTextStyle ? style : undefined
  }
}

const TEXT_FIELD_NAMES: ReadonlySet<string> = new Set(TEXT_STYLE_FIELDS)

/** The fields a text style gives a layer. One without a decoration takes the layer's away. */
export function textStyleValues(
  style: Partial<StyleSource>
): Partial<Pick<NodeChange, TextStyleField>> {
  const { textDecoration } = style
  const set = pickBy(style, (value, name) => value !== undefined && TEXT_FIELD_NAMES.has(name))
  return { ...set, textDecoration }
}
