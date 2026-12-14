import { Allow, parseJSON } from 'partial-json'
import * as v from 'valibot'

const coordinate = v.optional(v.pipe(v.number(), v.finite()))
const placement = {
  parent_id: v.optional(v.string()),
  replace_id: v.optional(v.string()),
  insert_index: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  x: coordinate,
  y: coordinate
}
const schema = v.object({ jsx: v.string(), ...placement })
const htmlSchema = v.object({ html: v.string(), ...placement })
export type HTMLPreviewInput = v.InferOutput<typeof htmlSchema>

export type RenderPreviewInput = v.InferOutput<typeof schema>

function partialInput(source: string): unknown {
  try {
    // Omit unfinished numbers rather than guessing coordinates (for example x: 1e).
    return parseJSON(source, Allow.STR | Allow.OBJ)
  } catch {
    return null
  }
}

export function readPreviewInput(source: string): RenderPreviewInput | null {
  const result = v.safeParse(schema, partialInput(source))
  return result.success ? result.output : null
}

export function readHTMLPreviewInput(source: string): HTMLPreviewInput | null {
  const result = v.safeParse(htmlSchema, partialInput(source))
  return result.success && result.output.html.trim() ? result.output : null
}
