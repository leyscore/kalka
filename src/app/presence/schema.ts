import { compact } from 'es-toolkit'
import * as v from 'valibot'

import type { RemotePeer } from '@/app/collab/types'
import { PEER_COLORS } from '@/constants'

/**
 * What a collaborator's browser may publish. The limits hold for a broken or hostile peer too, so
 * none can flood the canvas; the exported ones also bound what this app publishes itself.
 */
export const MAX_AGENTS_PER_PEER = 16
export const MAX_NAME_LENGTH = 40
export const MAX_AGENT_NOTE_LENGTH = 80
/** Outlines around what one agent streams before it becomes layers. */
export const MAX_OUTLINE = 32
/** Layers one agent holds as being built. */
export const MAX_WORKING = 64
/** Sections in one agent's plan, which `plan_sections` limits alike. */
export const MAX_PLAN_SECTIONS = 16
const MAX_SECTION_HEIGHT = 8000
const MAX_SELECTED_LAYERS = 256
const MAX_ID_LENGTH = 64
const ZOOM_RANGE = [0.02, 256] as const

const number = v.pipe(v.number(), v.finite())
const between = (min: number, max: number) => v.pipe(number, v.minValue(min), v.maxValue(max))
const text = (maxLength: number) => v.pipe(v.string(), v.maxLength(maxLength))
const id = text(MAX_ID_LENGTH)
const ids = (maxLength: number) => v.pipe(v.array(id), v.maxLength(maxLength))
const displayName = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_NAME_LENGTH))
const size = v.pipe(number, v.minValue(0))
const channel = between(0, 1)

/** A field that reads as absent when it is malformed, so one bad value does not cost the peer. */
function optional<Schema extends v.GenericSchema>(schema: Schema) {
  return v.fallback(v.optional(schema), undefined)
}

const color = v.object({
  r: channel,
  g: channel,
  b: channel,
  a: v.fallback(channel, 1)
})
const pagePoint = { x: number, y: number, pageId: id }
const section = v.object({ name: displayName, height: between(1, MAX_SECTION_HEIGHT) })
const outlinedBox = v.object({ x: number, y: number, width: size, height: size })

export const agentSchema = v.object({
  id,
  // A callsign such as "Fern", which no other agent in the room has.
  name: displayName,
  kind: v.picklist(['mcp', 'chat', 'harness', 'acp']),
  status: v.picklist(['idle', 'thinking', 'editing']),
  model: optional(text(MAX_NAME_LENGTH)),
  // Only when its owner runs several at once; alone, an agent shows in its owner's color.
  color: optional(color),
  // What it says it is doing, from `set_status`; shown while it works and cleared when it rests.
  note: optional(text(MAX_AGENT_NOTE_LENGTH)),
  // What it says it will build, top to bottom, from `plan_sections`. The canvas outlines what is
  // still to come, and the chat lists it under the build step.
  plan: optional(v.pipe(v.array(section), v.maxLength(MAX_PLAN_SECTIONS))),
  // Its page, which is known before it touches a layer; then the place of the last ones it did.
  pageId: optional(id),
  cursor: optional(v.object(pagePoint)),
  selection: optional(ids(MAX_SELECTED_LAYERS)),
  // Boxes around what it streams, on the cursor's page, until layers take their place.
  outline: optional(v.pipe(v.array(outlinedBox), v.maxLength(MAX_OUTLINE))),
  // The outermost layers it is still building. They carry its name until it lets go of them.
  working: optional(ids(MAX_WORKING))
})

/** A malformed agent is left out; a list longer than allowed is dropped whole. */
const agentsSchema = v.fallback(
  v.pipe(
    v.array(v.fallback(v.nullable(agentSchema), null)),
    v.maxLength(MAX_AGENTS_PER_PEER),
    v.transform(compact)
  ),
  []
)

export const peerSchema = v.object({
  user: v.object({
    name: optional(displayName),
    color: optional(color),
    avatar: optional(id)
  }),
  // The zoom they look at the page with lets whoever follows them match it.
  cursor: optional(v.object({ ...pagePoint, zoom: optional(between(...ZOOM_RANGE)) })),
  selection: optional(ids(MAX_SELECTED_LAYERS)),
  agents: v.optional(agentsSchema, []),
  // The version of the shared layer tree their build writes.
  treeFormat: optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
  // Whether they can send the document to someone who still waits for it.
  hasFile: optional(v.boolean())
})

/** The collaborator behind an awareness state, or null when it does not say who they are. */
export function parsePeer(clientId: number, state: unknown): RemotePeer | null {
  const parsed = v.safeParse(peerSchema, state)
  if (!parsed.success) return null
  const { user, hasFile = false, ...shared } = parsed.output
  return {
    ...shared,
    clientId,
    hasFile,
    name: user.name ?? 'Anonymous',
    color: user.color ?? PEER_COLORS[clientId % PEER_COLORS.length],
    avatarSeed: user.avatar
  }
}
