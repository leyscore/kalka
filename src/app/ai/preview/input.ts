import { Allow, parseJSON } from 'partial-json'
import * as v from 'valibot'

const coordinate = v.pipe(v.number(), v.finite())
/** Where the layers go, as far as the agent has said yet. */
const { entries: placement } = v.partial(
  v.object({
    x: coordinate,
    y: coordinate,
    insert_index: v.pipe(v.number(), v.integer(), v.minValue(0)),
    parent_id: v.string(),
    replace_id: v.string()
  })
)
const schema = v.object({ jsx: v.string(), ...placement })
const htmlSchema = v.object({ html: v.string(), ...placement })
export type HTMLPreviewInput = v.InferOutput<typeof htmlSchema>

export type RenderPreviewInput = v.InferOutput<typeof schema>

function partialInput(source: string): unknown {
  try {
    // Allows cut-off strings and objects but not numbers: `x: 1` may be the start of `x: 120`.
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
