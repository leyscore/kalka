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

type AssetRef = NonNullable<StyleReference['assetRef']>

/** The ID here of an asset of a library, in the version asked for or else in the one there is. */
function assetId({ key, version }: AssetRef, ids: ReadonlyMap<string, string>): string | undefined {
  return (version ? ids.get(atVersion(key, version)) : undefined) ?? ids.get(key)
}

/** The style a record refers to, which can be one of the file or of a library. */
export function referencedStyle(
  styles: StyleChangeMap,
  reference: StyleReference | undefined,
  assetRefs?: ReadonlyMap<string, string>
): Partial<StyleSource> | undefined {
  const { guid, assetRef } = reference ?? {}
  const id = guid ? guidToString(guid) : assetRef && assetRefs && assetId(assetRef, assetRefs)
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
