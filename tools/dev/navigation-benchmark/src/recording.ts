import * as v from 'valibot'

const time = v.pipe(v.number(), v.minValue(0))
const releasedByDefault = v.optional(v.boolean(), false)

const WheelSampleSchema = v.object({
  timeMs: time,
  deltaX: v.number(),
  deltaY: v.number(),
  deltaMode: v.number(),
  clientX: v.number(),
  clientY: v.number(),
  ctrlKey: releasedByDefault,
  metaKey: releasedByDefault,
  shiftKey: releasedByDefault,
  cancelable: v.optional(v.boolean(), true),
  directionInvertedFromDevice: v.optional(v.boolean())
})

export type WheelSample = v.InferOutput<typeof WheelSampleSchema>

const TraceEventSchema = v.object({
  name: v.string(),
  timestamp: v.number(),
  detail: v.record(v.string(), v.nullable(v.union([v.boolean(), v.number(), v.string()])))
})

const isInOrder = (samples: WheelSample[]) =>
  samples.every(({ timeMs }, index) => index === 0 || timeMs >= samples[index - 1].timeMs)

/** A gesture and what the canvas did with it, as `kalka.test.navigation` records them. */
export const RecordingSchema = v.object({
  schemaVersion: v.literal(1),
  name: v.pipe(v.string(), v.nonEmpty()),
  source: v.picklist(['macos-trackpad', 'synthetic']),
  recordedAt: v.string(),
  environment: v.record(v.string(), v.union([v.number(), v.string()])),
  initialViewport: v.object({ panX: v.number(), panY: v.number(), zoom: v.number() }),
  wheel: v.pipe(
    v.array(WheelSampleSchema),
    v.check(isInOrder, 'Wheel samples must be ordered by timeMs')
  ),
  trace: v.array(TraceEventSchema)
})

export type Recording = v.InferOutput<typeof RecordingSchema>
export type TraceEvent = v.InferOutput<typeof TraceEventSchema>

/** Reads a JSON file whose shape the schema describes. */
export async function readJSON<Schema extends v.GenericSchema>(
  schema: Schema,
  file: string
): Promise<v.InferOutput<Schema>> {
  return v.parse(schema, await Bun.file(file).json())
}
