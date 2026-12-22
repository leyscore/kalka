import * as v from 'valibot'

/** Parses `text` as JSON of the given shape; errors start with where the text came from. */
export function parseAs<Schema extends v.GenericSchema>(
  schema: Schema,
  text: string,
  { from, expected }: { from: string; expected: string }
): v.InferOutput<Schema> {
  const json = v.safeParse(v.pipe(v.string(), v.parseJson()), text)
  if (!json.success) throw new Error(`${from}: invalid JSON`)
  const parsed = v.safeParse(schema, json.output)
  if (!parsed.success) throw new Error(`${from}: ${expected}: ${v.summarize(parsed.issues)}`)
  return parsed.output
}
