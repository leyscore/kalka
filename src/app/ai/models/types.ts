import type { AIProviderID } from '@kalka/core/constants'

/** What a model can do beyond writing: call the drawing tools, and read images. */
export const AI_MODEL_CAPABILITIES = ['tools', 'vision'] as const
export type AIModelCapability = (typeof AI_MODEL_CAPABILITIES)[number]

/** `default` leaves the effort to the provider; the rest follow the AI SDK reasoning levels. */
export const THINKING_LEVELS = [
  'default',
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh'
] as const
export type ThinkingLevel = (typeof THINKING_LEVELS)[number]

/** What Pi may do without asking. */
export const HARNESS_PERMISSION_MODES = ['allow-reads', 'allow-edits', 'allow-all'] as const
export type HarnessPermissionMode = (typeof HARNESS_PERMISSION_MODES)[number]

/** How to reach a provider. Models of the same provider share one, and with it one key. */
export type AIModelConnection = {
  id: string
  providerID: AIProviderID
  /** The server's address, for a compatible provider. */
  customBaseURL: string
  customAPIType: 'completions' | 'responses'
  /** Names the key in the credential store; the key itself is never here. */
  credentialProfileId: string
}

export type AIModelProfileId = `model-${string}`

/** A model you set up. */
export type AIModelProfile = {
  id: AIModelProfileId
  name: string
  connectionId: string
  /** Picked from the provider's list, unless one is typed in `customModelID`. */
  modelID: string
  customModelID: string
  maxOutputTokens: number
  thinkingLevel: ThinkingLevel
  /** Only for Pi. */
  harnessPermissionMode?: HarnessPermissionMode
  capabilities: AIModelCapability[]
}

/** A model being set up or edited, together with the connection it asks for. */
export type AIModelProfileDraft = Omit<
  Required<AIModelProfile> & AIModelConnection,
  'id' | 'connectionId' | 'credentialProfileId'
> & {
  /** The model it edits; null for a new one. */
  profileId: AIModelProfileId | null
  sourceConnectionId: string | null
}

/** What the app asks models to do: draw, look over a design, do small tasks, read images. */
export const AI_MODEL_ROLES = ['design', 'review', 'fast', 'vision'] as const
export type AIModelRole = (typeof AI_MODEL_ROLES)[number]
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
  requestedRole: AIModelRole
  profile: AIModelProfile
  connection: AIModelConnection
}
