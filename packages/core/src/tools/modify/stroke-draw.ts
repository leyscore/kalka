import * as v from 'valibot'

import { KalkaAPI, type StrokeDrawChange } from '#core/kalka-api'
import { nodeIdInput, oneOf } from '#core/tools/input'
import { reporting } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'
import { STROKE_BRUSHES, STROKE_WIDTH_PRESET_IDS } from '#core/vector/stroke-outline'

const NO_BRUSH = 'none'
const BRUSHES = (['STRETCH', 'SCATTER'] as const).flatMap((type) =>
  STROKE_BRUSHES[type].map((id) => `${type}:${id}`)
)

export const setStrokeDraw = defineTool({
  name: 'set_stroke_draw',
  description:
    "Set a vector's or line's Figma Draw stroke: a width profile that thickens and thins it " +
    'along the path, and a brush it is drawn with. Leave a field out to keep it; "uniform" ' +
    'and "none" clear them. Returns the width profile points and the brush.',
  execution: RUN.properties,
  input: v.strictObject({
    id: nodeIdInput,
    width_profile: v.optional(oneOf(STROKE_WIDTH_PRESET_IDS, 'Width profile preset')),
    brush: v.optional(
      oneOf(
        [NO_BRUSH, ...BRUSHES],
        'Brush as TYPE:id: a stretch brush bends one shape along the path, a scatter brush drops copies'
      )
    )
  }),
  execute: (figma, { id, width_profile: widthProfile, brush }) =>
    reporting(() => {
      const change: StrokeDrawChange = {
        ...(widthProfile && { widthProfile }),
        ...(brush && { brush: brush === NO_BRUSH ? null : brush })
      }
      return { id, ...new KalkaAPI(figma).setStrokeDraw(id, change) }
    })
})
