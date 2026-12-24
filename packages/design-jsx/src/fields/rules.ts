import type { SceneNode } from '@kalka/scene-graph'

import { designJSXProp } from '../schema'

export type Props = Readonly<Record<string, unknown>>
export type Fields = Partial<SceneNode>
type FieldName = keyof SceneNode

/**
 * Reads one thing from an element's props into the scene fields it stands for. Rules run in
 * order, so a later one wins over an earlier one that sets the same field.
 */
export type FieldRule = (props: Props, fields: Fields) => void

function assign(fields: Fields, names: readonly FieldName[], value: unknown): void {
  for (const name of names) Object.assign(fields, { [name]: value })
}

/** Any value given, as it is. */
export const asGiven =
  (prop: string, ...names: FieldName[]): FieldRule =>
  (props, fields) => {
    if (props[prop] !== undefined) assign(fields, names, props[prop])
  }

/** A number under any of the property's names; other values are left out. */
export const numeric =
  (prop: string, ...names: FieldName[]): FieldRule =>
  (props, fields) => {
    const value = designJSXProp(props, prop)
    if (typeof value === 'number') assign(fields, names, value)
  }

export const finite =
  (prop: string, name: FieldName): FieldRule =>
  (props, fields) => {
    if (Number.isFinite(props[prop])) assign(fields, [name], props[prop])
  }

export const toggle =
  (prop: string, name: FieldName): FieldRule =>
  (props, fields) => {
    if (typeof props[prop] === 'boolean') assign(fields, [name], props[prop])
  }

/** Text the scene keeps in capitals, such as a blend mode. */
export const capitals =
  (prop: string, name: FieldName): FieldRule =>
  (props, fields) => {
    const value = props[prop]
    if (typeof value === 'string') assign(fields, [name], value.toUpperCase())
  }

/** The scene's names for a property's values, by the word JSX uses. */
export type Vocabulary<Value> = Readonly<Partial<Record<string, Value>>>

/** The vocabulary of a property whose words are the scene's own names in lowercase. */
export const inLowercase = <Value extends string>(...values: Value[]): Vocabulary<Value> =>
  Object.fromEntries(values.map((value) => [value.toLowerCase(), value]))

/** A value to look up as it is written; other than text, it matches no word. */
export const asWord = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The value a word stands for, however it is capitalized. */
export function translate<Value>(words: Vocabulary<Value>, value: unknown): Value | undefined {
  return typeof value === 'string' ? words[value.toLowerCase()] : undefined
}

/** A word from a vocabulary; one it does not have sets `otherwise`, or nothing without it. */
export const word =
  <Name extends FieldName>(
    prop: string,
    name: Name,
    words: Vocabulary<SceneNode[Name]>,
    otherwise?: SceneNode[Name]
  ): FieldRule =>
  (props, fields) => {
    const value = designJSXProp(props, prop)
    if (typeof value !== 'string') return
    const translated = translate(words, value) ?? otherwise
    if (translated !== undefined) assign(fields, [name], translated)
  }

/** Several rules as one. */
export const all =
  (...rules: FieldRule[]): FieldRule =>
  (props, fields) => {
    for (const rule of rules) rule(props, fields)
  }
