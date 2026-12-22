import type { InferOutput } from 'valibot'

import type { agentSchema } from './schema'

/**
 * An agent as its owner publishes it, which `./schema.ts` describes: metadata only, never prompts
 * or tool arguments. What its `render` call streams travels apart (`./preview-stream.ts`).
 */
export type AgentPresence = InferOutput<typeof agentSchema>

/** What runs the agent. */
export type AgentKind = AgentPresence['kind']

/** Who to keep in view: a person in the room, or any agent, ours or theirs. */
export type FollowTarget = { kind: 'person'; clientId: number } | { kind: 'agent'; agentId: string }
