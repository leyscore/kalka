import * as v from 'valibot'

import type { PluginDataEntry } from '../types'

/** The plugin id Kalka keeps its own state under, on nodes and in `.fig` files. */
export const KALKA_PLUGIN_ID = 'kalka'

/**
 * Plugin ids written before the app was renamed Kalka. Files saved then, and `.fig` files from
 * the editor Kalka is forked from, keep them; reading maps them to the current ids.
 */
const LEGACY_PLUGIN_IDS: Readonly<Record<string, string>> = {
  'open-pencil': KALKA_PLUGIN_ID,
  'open-pencil-dom-css': 'kalka-dom-css'
}

/** A plugin id as Kalka reads it: a legacy id becomes the one Kalka writes today. */
export function canonicalPluginId(pluginId: string): string {
  return LEGACY_PLUGIN_IDS[pluginId] ?? pluginId
}

/**
 * Whether a field goes along when its layer is copied to another document. `content` does: only
 * plugin data holds it. `format` doesn't have to, since it writes down a field of the layer that
 * `.fig` files have no place for, and the layer has it anyway. `bookkeeping` must not: it says
 * where this very layer or document comes from.
 */
export type PluginDataRole = 'content' | 'format' | 'bookkeeping'

export interface PluginDataKey {
  readonly key: string
  readonly role: PluginDataRole
}

/** A key of Kalka's, with what the text stored under it means. */
export interface PluginDataField<T> extends PluginDataKey {
  /** The value of a stored text, or undefined for none or for one that Kalka can't have written. */
  decode(value: string | null | undefined): T | undefined
  encode(value: T): string
}

/** Reads through `stored`. Anyone can edit a file, so what it refuses counts as not there. */
function fieldReadBy<T>(
  { key, role }: PluginDataKey,
  stored: v.GenericSchema<unknown, T>,
  encode: (value: T) => string
): PluginDataField<T> {
  const decode = (text: string | null | undefined) => {
    const result = v.safeParse(stored, text)
    return result.success ? result.output : undefined
  }
  return { key, role, decode, encode }
}

/** A field that holds JSON of a given shape. */
export function jsonPluginDataField<T>(
  key: string,
  role: PluginDataRole,
  shape: v.GenericSchema<unknown, T>
): PluginDataField<T> {
  const stored = v.pipe(v.string(), v.parseJson(), shape)
  return fieldReadBy({ key, role }, stored, (value) => JSON.stringify(value))
}

/** A field that holds one of a few words, as they are. */
export function textPluginDataField<const T extends string>(
  key: string,
  role: PluginDataRole,
  words: readonly T[]
): PluginDataField<T> {
  return fieldReadBy({ key, role }, v.picklist(words), (word) => word)
}

type Entries = readonly PluginDataEntry[]

export function isPluginDataEntry(entry: PluginDataEntry, { key }: PluginDataKey): boolean {
  return entry.key === key && entry.pluginId === KALKA_PLUGIN_ID
}

export function hasPluginData(entries: Entries | undefined, field: PluginDataKey): boolean {
  return entries?.some((entry) => isPluginDataEntry(entry, field)) ?? false
}

/** The value of a field kept once. Only its first entry counts, even when it can't be read. */
export function readPluginData<T>(
  entries: Entries | undefined,
  field: PluginDataField<T>
): T | undefined {
  const entry = entries?.find((candidate) => isPluginDataEntry(candidate, field))
  return field.decode(entry?.value)
}

/** The values of a field that has an entry for each, without those that can't be read. */
export function readAllPluginData<T>(entries: Entries | undefined, field: PluginDataField<T>): T[] {
  const values: T[] = []
  for (const entry of entries ?? []) {
    const value = isPluginDataEntry(entry, field) ? field.decode(entry.value) : undefined
    if (value !== undefined) values.push(value)
  }
  return values
}

export function pluginDataEntry<T>(field: PluginDataField<T>, value: T): PluginDataEntry {
  return { pluginId: KALKA_PLUGIN_ID, key: field.key, value: field.encode(value) }
}

/** The entries but for some of Kalka's fields. What other plugins stored is never touched. */
export function withoutPluginData(
  entries: Entries,
  fields: readonly PluginDataKey[]
): PluginDataEntry[] {
  const removed = new Set(fields.map((field) => field.key))
  return entries.filter(({ pluginId, key }) => pluginId !== KALKA_PLUGIN_ID || !removed.has(key))
}

/** The entries with a new value for a field, or without the field for `undefined`. */
export function withPluginData<T>(
  entries: Entries,
  field: PluginDataField<T>,
  value: T | undefined
): PluginDataEntry[] {
  return withAllPluginData(entries, field, value === undefined ? [] : [value])
}

/** The entries with these values, and no other, for a field that has an entry for each. */
export function withAllPluginData<T>(
  entries: Entries,
  field: PluginDataField<T>,
  values: readonly T[]
): PluginDataEntry[] {
  const others = withoutPluginData(entries, [field])
  return others.concat(values.map((value) => pluginDataEntry(field, value)))
}
