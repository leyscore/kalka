import { compact } from 'es-toolkit'
import * as v from 'valibot'

import type { RemotePeer } from '@/app/collab/types'
import { PEER_COLORS } from '@/constants'

import { AGENT_KINDS, AGENT_STATUSES } from './types'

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
const displayName = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.maxLength(MAX_NAME_LENGTH)
)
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

const agentSchema = v.object({
  id,
  name: displayName,
  kind: v.picklist(AGENT_KINDS),
  status: v.picklist(AGENT_STATUSES),
  model: optional(text(MAX_NAME_LENGTH)),
  color: optional(color),
  note: optional(text(MAX_AGENT_NOTE_LENGTH)),
  plan: optional(v.pipe(v.array(section), v.maxLength(MAX_PLAN_SECTIONS))),
  pageId: optional(id),
  cursor: optional(v.object(pagePoint)),
  selection: optional(ids(MAX_SELECTED_LAYERS)),
  outline: optional(v.pipe(v.array(outlinedBox), v.maxLength(MAX_OUTLINE))),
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

const peerSchema = v.object({
  user: v.object({
    name: optional(displayName),
    color: optional(color),
    avatar: optional(id)
  }),
  cursor: optional(v.object({ ...pagePoint, zoom: optional(between(...ZOOM_RANGE)) })),
  selection: optional(ids(MAX_SELECTED_LAYERS)),
  agents: v.optional(agentsSchema, []),
  treeFormat: optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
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
