import * as v from 'valibot'

/**
 * Checks what a script passed against `schema`. A value that does not fit throws `heading`, then
 * each problem with its path on a line of its own, the wording Core gives tool arguments.
 */
export function parseScriptInput<Schema extends v.GenericSchema>(
  heading: string,
  schema: Schema,
  input: unknown
): v.InferOutput<Schema> {
  const parsed = v.safeParse(schema, input)
  if (!parsed.success) throw new Error([heading, v.summarize(parsed.issues)].join(':\n'))
  return parsed.output
}

/** Whether a value is an object with named fields, rather than null, an array, or a primitive. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
