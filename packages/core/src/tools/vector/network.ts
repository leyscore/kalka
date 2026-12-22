import * as v from 'valibot'

import { validateVectorNetwork, type VectorNetwork } from '@kalka/scene-graph'

import type { ToolFailure } from '#core/tools/layers'

const coordinate = v.pipe(v.number(), v.finite())
const position = v.object({ x: coordinate, y: coordinate })
const index = v.pipe(v.number(), v.integer())
/** A handle that is left out makes its end of the segment straight. */
const handle = v.optional(position, () => ({ x: 0, y: 0 }))

const vertex = v.object({
  ...position.entries,
  strokeCap: v.optional(v.string()),
  strokeJoin: v.optional(v.string()),
  cornerRadius: v.optional(coordinate),
  handleMirroring: v.optional(v.picklist(['NONE', 'ANGLE', 'ANGLE_AND_LENGTH']))
})

const segment = v.object({ start: index, end: index, tangentStart: handle, tangentEnd: handle })

const region = v.object({
  windingRule: v.picklist(['NONZERO', 'EVENODD']),
  loops: v.array(v.array(index))
})

/**
 * The network check comes first, as it knows which indexes exist and which segments chain into a
 * region; the shape then types the value and fills in what the JSON may leave out.
 */
const writtenNetwork = v.pipe(
  v.string(),
  v.parseJson(),
  v.rawCheck<unknown>(({ dataset, addIssue }) => {
    const problems = dataset.typed ? validateVectorNetwork(dataset.value) : []
    for (const message of problems) addIssue({ message })
  }),
  v.object({
    vertices: v.array(vertex),
    segments: v.array(segment),
    regions: v.optional(v.array(region), () => [])
  })
)

/** Reads the network a model wrote as JSON; what is wrong with it comes back as a tool error. */
export function parseVectorNetworkJSON(json: string): { network: VectorNetwork } | ToolFailure {
  const { success, issues, output } = v.safeParse(writtenNetwork, json)
  if (success) return { network: output }
  if (issues.some(({ type }) => type === 'parse_json')) {
    return { error: 'Invalid VectorNetwork JSON' }
  }
  return { error: `Invalid VectorNetwork: ${issues.map(({ message }) => message).join('; ')}` }
}
