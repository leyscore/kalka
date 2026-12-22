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
  /** The source id of the component an instance shows. */
  main: v.nullable(v.string()),
  /** Visible paints as `TYPE r,g,b a%`, which keeps a transparency difference legible. */
  fills: v.array(v.string()),
  strokes: v.array(v.string())
})

export type CapturedNode = v.InferOutput<typeof CapturedNodeSchema>
