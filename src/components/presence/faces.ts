/**
 * `waiting` on the person's answer, `review` once its screens are done and nobody saw them,
 * `stopped` when its last reply failed.
 */
export type AgentFaceState = 'ready' | 'working' | 'waiting' | 'review' | 'stopped'

/** An agent as its creature shows it: who, in which color, and what it is up to. */
export interface AgentFace {
  name: string
  /** Its color, as a CSS color. */
  color: string
  state: AgentFaceState
  /** Its conversation in the chat, null inside for the main one; none for an outside agent. */
  conversation: { agent: string | null } | null
}
