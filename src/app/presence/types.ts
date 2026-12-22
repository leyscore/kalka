import type { PlannedSection } from '@kalka/core/figma-api'
import type { Color, Rect } from '@kalka/scene-graph/primitives'

export const AGENT_KINDS = ['chat', 'acp', 'harness', 'mcp'] as const
export type AgentKind = (typeof AGENT_KINDS)[number]

export const AGENT_STATUSES = ['thinking', 'editing', 'idle'] as const
export type AgentStatus = (typeof AGENT_STATUSES)[number]

export interface PresencePoint {
  x: number
  y: number
  pageId: string
}

/** Includes the zoom, so that following a person shows what they see. */
export interface PersonPoint extends PresencePoint {
  zoom?: number
}

/** People are known by their connection, agents by an id of their own. */
export type FollowTarget = { kind: 'person'; clientId: number } | { kind: 'agent'; agentId: string }

/** A section an agent announced: its name and its approximate height in pixels. */
export type AgentPlanSection = PlannedSection

/**
 * What everyone in a room learns about an agent. Prompts and tool arguments stay with its owner;
 * drafts are sent separately, see `./preview-stream.ts`.
 */
export interface AgentPresence {
  id: string
  /** Made up, such as "Fern", and used by one agent at a time in the room. */
  name: string
  kind: AgentKind
  model?: string
  /**
   * Its own color when its owner runs more than one agent at once; absent, it shows in its
   * owner's color.
   */
  color?: Color
  status: AgentStatus
  /**
   * What the agent says it is doing now, such as "Composing the hero", from `set_status`; shown
   * after its name while it works, and cleared when it rests.
   */
  note?: string
  /**
   * The sections the agent says it will build, top to bottom, from `plan_sections`; the canvas
   * shows those not built yet as outlines, and the chat lists them under the build step.
   */
  plan?: AgentPlanSection[]
  /** Set as soon as the agent starts, when it has no cursor yet. */
  pageId?: string
  /** On the layers of its latest call. */
  cursor?: PresencePoint
  selection?: string[]
  /** Boxes of a draft that has no layers yet. Same page and units as `cursor`. */
  outline?: Rect[]
  /**
   * Layers the agent is building and has not released yet, the outermost of each group it
   * wrote; the canvas marks them with its name until it finishes or goes quiet.
   */
  working?: string[]
}
