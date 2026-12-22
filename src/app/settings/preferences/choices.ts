/** `system` follows the person's reduced motion setting. */
export const ANIMATION_PREFERENCES = ['system', 'off'] as const

/** How an agent's reasoning shows in the chat. */
export const REASONING_DISPLAYS = ['collapsed', 'while-thinking', 'expanded'] as const
export type ReasoningDisplay = (typeof REASONING_DISPLAYS)[number]

/** The size of the pictures kept from before and after an AI edit; `off` keeps only its code. */
export const CHANGE_PREVIEW_SIZES = ['off', 'small', 'medium', 'large'] as const
export type ChangePreviewSize = (typeof CHANGE_PREVIEW_SIZES)[number]

/** How long one reply may run before the chat stops it; `off` lets it run to the end. */
export const RUN_TIME_LIMITS = ['off', '2m', '10m'] as const
export type RunTimeLimit = (typeof RUN_TIME_LIMITS)[number]

/**
 * What the chat's agent does without asking. It always draws, except with `read`, which leaves
 * the document and the person's files as they are.
 */
export const AGENT_ACCESS = ['read', 'ask', 'auto', 'full'] as const
export type AgentAccess = (typeof AGENT_ACCESS)[number]

/** Whether the chat's agent searches and reads the web. */
export const WEB_ACCESS = ['off', 'ask', 'on'] as const
export type WebAccess = (typeof WEB_ACCESS)[number]

/** How many agents may work in one document at once, the main one included. */
export const AGENTS_AT_ONCE = [2, 3, 4, 5, 6] as const

/** What shows behind the artboards: Kalka's canvas color, or the page color the document saved. */
export const CANVAS_BACKGROUNDS = ['kalka', 'document'] as const

/** Which rules the design check starts from. */
export const DESIGN_CHECK_PRESETS = ['recommended', 'strict', 'accessibility'] as const
export type DesignCheckPreset = (typeof DESIGN_CHECK_PRESETS)[number]

/** The code the Code panel shows first. */
export const CODE_SOURCES = ['design-jsx', 'tailwind-jsx', 'html-css'] as const

/**
 * How much of the editor is about AI. `design` hides the AI features, `balanced` keeps them at
 * hand without putting them first, `ai` puts them first.
 */
export const WORKFLOW_FOCUSES = ['design', 'balanced', 'ai'] as const
export type WorkflowFocus = (typeof WORKFLOW_FOCUSES)[number]

/** Services that transcribe with the person's own key. */
export const SPEECH_SERVICES = ['openai', 'elevenlabs', 'groq'] as const
export type SpeechService = (typeof SPEECH_SERVICES)[number]

/**
 * What turns dictation into text. `auto` takes what is on the computer first, `computer` never
 * sends the voice anywhere, and a service is used only once the person picks it.
 */
export const DICTATION_ENGINES = ['auto', 'computer', ...SPEECH_SERVICES] as const
export type DictationChoice = (typeof DICTATION_ENGINES)[number]

/** The design-reference libraries Kalka offers to connect. */
export const REFERENCE_LIBRARIES = ['inspo', 'mobbin', 'refero'] as const
export type ReferenceLibraryKey = (typeof REFERENCE_LIBRARIES)[number]

/** Whether a first-run step (the welcome, the AI setup, the editor tour) is still to show. */
export const ONBOARDING_STEP_STATES = ['pending', 'done'] as const

/** What the person told the welcome they came for. */
export const ONBOARDING_ROLES = ['design', 'build', 'both', 'ai'] as const

/** What the person does, from the welcome's About you step. */
export const ONBOARDING_JOBS = [
  'designer',
  'developer',
  'product',
  'founder',
  'marketing',
  'student',
  'other'
] as const
export type OnboardingJob = (typeof ONBOARDING_JOBS)[number]

export const ONBOARDING_TEAM_SIZES = ['solo', 'small', 'medium', 'large', 'larger'] as const
export type OnboardingTeamSize = (typeof ONBOARDING_TEAM_SIZES)[number]

/** What the person means to design first; several can apply. */
export const ONBOARDING_DESIGNS = ['websites', 'apps', 'brand', 'systems'] as const

/** How the person heard of Kalka. */
export const ONBOARDING_SOURCES = [
  'search',
  'x',
  'linkedin',
  'youtube',
  'github',
  'producthunt',
  'friend',
  'ai',
  'other'
] as const
export type OnboardingSource = (typeof ONBOARDING_SOURCES)[number]
