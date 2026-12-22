import type { InferOutput } from 'valibot'

import type * as shape from '@/app/ai/models/shape'

export type AIModelCapability = (typeof shape.AI_MODEL_CAPABILITIES)[number]
export type ThinkingLevel = (typeof shape.THINKING_LEVELS)[number]

export type AIModelConnection = InferOutput<typeof shape.Connection>
export type AIModelProfile = InferOutput<typeof shape.Profile>
export type AIModelProfileId = AIModelProfile['id']

/** A model being set up or edited, together with the connection it asks for. */
export type AIModelProfileDraft = Omit<
  Required<AIModelProfile> & AIModelConnection,
  'id' | 'connectionId' | 'credentialProfileId'
> & {
  /** The model it edits; null for a new one. */
  profileId: AIModelProfileId | null
  sourceConnectionId: string | null
}

/** What the app asks models to do: draw, draw beside the main agent, look over a design, do small tasks, read images. */
export const AI_MODEL_ROLES = ['design', 'team', 'review', 'fast', 'vision'] as const
export type AIModelRole = (typeof AI_MODEL_ROLES)[number]
/** The roles the guided setup asks about: added agents follow the Design model until changed. */
export const SETUP_MODEL_ROLES = ['design', 'review', 'fast', 'vision'] as const
export type SetupModelRole = (typeof SETUP_MODEL_ROLES)[number]
export type OptionalAIModelRole = Exclude<AIModelRole, 'design'>

/** The model that takes a role besides Design: its own, the Design model, or none. */
export type AIModelRoleAssignment = AIModelProfileId | 'design' | null
export type AIModelAssignments = { design: AIModelProfileId } & Record<
  OptionalAIModelRole,
  AIModelRoleAssignment
>

export type AIModelSettings = {
  version: 1
  connections: AIModelConnection[]
  models: AIModelProfile[]
  assignments: AIModelAssignments
}

/** Who answers in a role, and how to reach it. */
export type ResolvedAIModelRole = {
  profile: AIModelProfile
  connection: AIModelConnection
}
