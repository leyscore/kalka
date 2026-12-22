import { es, jsx, type SyntaxNode } from '@kalka/emit'

import { isRecord } from '../validation'

/** A helper called inside a value, such as `solid("#FF0000")` or `designVar("Space/small")`. */
export class HelperCall {
  readonly args: readonly JSXValue[]

  /** Undefined options at the end are left off, so the helper's own defaults apply. */
  constructor(
    readonly helper: string,
    ...args: (JSXValue | undefined)[]
  ) {
    while (args.length > 0 && args.at(-1) === undefined) args.pop()
    this.args = args.map((arg) => arg ?? null)
  }
}

/** What a prop can be set to. A field that is undefined is not written. */
export type JSXValue =
  | null
  | boolean
  | number
  | string
  | HelperCall
  | readonly JSXValue[]
  | JSXFields

export interface JSXFields {
  [field: string]: JSXValue | undefined
}

/** A prop the export may write; undefined when the layer has the value JSX gives it anyway. */
export type JSXProp = readonly [name: string, value: JSXValue | undefined]

/** A value worth writing only when it is not the usual one. */
export function unless<Value extends JSXValue | undefined>(
  usual: Value,
  value: Value
): Value | undefined {
  return value === usual ? undefined : value
}

/** A size or distance, which JSX leaves out at zero. */
export function positive(value: number): number | undefined {
  return value > 0 ? value : undefined
}

/** A flag, which JSX leaves out when it is off. */
export function flag(on: boolean): true | undefined {
  return on || undefined
}

/** Scene data written field by field. Throws on what JSX has no way to say, such as bytes. */
export function plainValue(data: unknown): JSXValue {
  switch (typeof data) {
    case 'string':
    case 'boolean':
      return data
    case 'number':
      if (Number.isFinite(data)) return data
      break
    default:
      if (data === null) return null
      if (Array.isArray(data)) return data.map(plainValue)
      if (isRecord(data)) return plainFields(data)
  }
  throw new TypeError(`Cannot write a ${typeof data} value as JSX`)
}

function plainFields(data: Record<string, unknown>): JSXFields {
  const fields: JSXFields = {}
  for (const [field, value] of Object.entries(data))
    if (value !== undefined) fields[field] = plainValue(value)
  return fields
}

const isList = (value: JSXValue): value is readonly JSXValue[] => Array.isArray(value)

function expression(value: JSXValue): SyntaxNode {
  if (value === null) return { type: 'Literal', value }
  if (typeof value !== 'object') return jsx.literal(value)
  if (value instanceof HelperCall) return es.call(value.helper, value.args.map(expression))
  if (isList(value)) return es.array(value.map(expression))
  const fields: [string, SyntaxNode][] = []
  for (const [field, item] of Object.entries(value))
    if (item !== undefined) fields.push([field, expression(item)])
  return es.object(fields)
}

/** A prop as it is written: `flex="row"`, `w={320}`, or the bare name when it is `true`. */
export function attribute(name: string, value: JSXValue): SyntaxNode {
  if (value === true) return jsx.attribute(name, null)
  const written =
    typeof value === 'string' ? jsx.stringValue(value) : jsx.container(expression(value))
  return jsx.attribute(name, written)
}
