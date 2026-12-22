import * as v from 'valibot'

/**
 * The arguments tools take, as short builders: each pairs a type with what the model is told
 * about it, since a tool's JSON Schema is all most callers ever see of it.
 */

interface NumberLimits {
  min?: number
  max?: number
  /** Exclusive lower limit. */
  above?: number
  integer?: true
}

/**
 * Accepts a number, or the same number written as a string, which models often send. JSON Schema
 * has no infinities, so finiteness is stated as limits that a schema can carry.
 */
export function toolNumber(schema: v.GenericSchema<number, number> = v.number()) {
  const bounded = v.pipe(schema, v.minValue(-Number.MAX_VALUE), v.maxValue(Number.MAX_VALUE))
  const written = v.pipe(
    v.string(),
    v.regex(/\S/, 'Expected a nonblank numeric string'),
    v.description(v.getDescription(schema) ?? 'Numeric value'),
    v.transform(Number),
    bounded
  )
  return v.union([bounded, written])
}

export const text = (about: string) => v.pipe(v.string(), v.description(about))

export const flag = (about: string) => v.pipe(v.boolean(), v.description(about))

export const oneOf = <const Options extends readonly string[]>(options: Options, about: string) =>
  v.pipe(v.picklist(options), v.description(about))

/** A list of strings, usually layer IDs, holding at least `atLeast` of them. */
export const textList = (about: string, atLeast = 1) =>
  v.pipe(v.array(v.string()), v.minLength(atLeast), v.description(about))

export function number(about: string, limits: NumberLimits = {}) {
  const checks: v.PipeItem<number, number, v.BaseIssue<unknown>>[] = []
  if (limits.integer) checks.push(v.integer())
  if (limits.above !== undefined) checks.push(v.gtValue(limits.above))
  if (limits.min !== undefined) checks.push(v.minValue(limits.min))
  if (limits.max !== undefined) checks.push(v.maxValue(limits.max))
  return toolNumber(v.pipe(v.number(), ...checks, v.description<number, string>(about)))
}

export const nodeIdInput = text('Node ID')

/** Which two layers a comparison reads. */
export const nodeComparisonInput = v.strictObject({
  from: text('The layer to start from, by ID'),
  to: text('The layer to compare it with, by ID')
})

export const positionInputs = {
  x: number('X position in the parent, or on the page'),
  y: number('Y position in the parent, or on the page')
}

/** The place a new layer takes among its parent's children. */
export const insertIndexInput = v.optional(number('Position among siblings (0 = first)'))

/** A layer ID the way Figma's links and MCP tools write it, `1-2` standing for `1:2`. */
export const figmaNodeIdInput = v.pipe(
  v.string(),
  v.transform((id) => id.trim().replace(/^(\d+)-(\d+)$/, '$1:$2')),
  v.description('Node ID such as 1:2 (the 1-2 form of Figma links also works)')
)

/**
 * What Figma's MCP tools take and Kalka has no use for. Accepting it lets a call written for
 * Figma run as it is: Kalka reads the document that is open, whatever the client's stack.
 */
export const figmaClientInputs = {
  fileKey: v.optional(text('Figma file key; ignored, Kalka reads the open document')),
  clientLanguages: v.optional(text('Languages of the client project; accepted and ignored')),
  clientFrameworks: v.optional(text('Frameworks of the client project; accepted and ignored'))
}
