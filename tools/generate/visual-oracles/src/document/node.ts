import * as v from 'valibot'

/** One layer as captures and saved baselines hold it, addressed by its position in the tree. */
export const CapturedNodeSchema = v.object({
  path: v.array(v.number()),
  type: v.string(),
  name: v.string(),
  visible: v.boolean(),
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number(),
  text: v.nullable(v.string()),
  /** For an instance: its component, by the id it has in the file. */
  main: v.nullable(v.string()),
  /** One text per visible paint, `TYPE r,g,b a%`, to be read in a diff. */
  fills: v.array(v.string()),
  strokes: v.array(v.string())
})

export type CapturedNode = v.InferOutput<typeof CapturedNodeSchema>
