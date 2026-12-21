import { useLocalStorage } from '@vueuse/core'
import { uniq } from 'es-toolkit'
import * as v from 'valibot'
import { computed, toRaw } from 'vue'

import { DEFAULT_SNAPPING_PREFERENCES, type SnappingPreferences } from '@kalka/core/editor'

import { DEFAULT_AGENT_STEPS, resolveAgentStepLimit } from '@/app/ai/chat/step-limit'

export const ANIMATION_PREFERENCES = ['system', 'off'] as const
export type AnimationPreference = (typeof ANIMATION_PREFERENCES)[number]

export const REASONING_DISPLAYS = ['collapsed', 'while-thinking', 'expanded'] as const
export type ReasoningDisplay = (typeof REASONING_DISPLAYS)[number]

export const CHANGE_PREVIEW_SIZES = ['off', 'small', 'medium', 'large'] as const
/** How large the before/after images kept for each AI edit are; `off` keeps only the JSX diff. */
export type ChangePreviewSize = (typeof CHANGE_PREVIEW_SIZES)[number]

/** How long one reply may run before the chat stops it; `off` lets it run to the end. */
export const RUN_TIME_LIMITS = ['off', '2m', '10m'] as const
export type RunTimeLimit = (typeof RUN_TIME_LIMITS)[number]

/** What shows behind the artboards: Kalka's canvas color, or the page color the document saved. */
export const CANVAS_BACKGROUNDS = ['kalka', 'document'] as const
export type CanvasBackground = (typeof CANVAS_BACKGROUNDS)[number]

export const DESIGN_CHECK_PRESETS = ['recommended', 'strict', 'accessibility'] as const
export type DesignCheckPreset = (typeof DESIGN_CHECK_PRESETS)[number]

export interface DesignCheckPreferences {
  /** Marks layers with errors and warnings on the canvas. */
  showOnCanvas: boolean
  preset: DesignCheckPreset
  /** Rules turned off on top of the preset. */
  disabledRules: string[]
}

/** Whether guided AI setup was offered and finished or skipped. */
export const AI_SETUP_STATES = ['pending', 'done'] as const
export type AISetupState = (typeof AI_SETUP_STATES)[number]

/** Whether a first-run step (the welcome, the editor tour) is still to show. */
export const ONBOARDING_STEP_STATES = ['pending', 'done'] as const
export type OnboardingStepState = (typeof ONBOARDING_STEP_STATES)[number]

/** What the person told the welcome they came for. */
export const ONBOARDING_ROLES = ['design', 'build', 'both', 'ai'] as const
export type OnboardingRole = (typeof ONBOARDING_ROLES)[number]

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
export type OnboardingDesign = (typeof ONBOARDING_DESIGNS)[number]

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

/** What the welcome asked about the person; every answer is optional and stays on this device. */
export interface OnboardingProfile {
  job: OnboardingJob | null
  company: string
  position: string
  teamSize: OnboardingTeamSize | null
  designs: OnboardingDesign[]
  source: OnboardingSource | null
}

/** The code the Code panel shows first. */
export const CODE_SOURCES = ['design-jsx', 'tailwind-jsx', 'html-css'] as const
export type DefaultCodeSource = (typeof CODE_SOURCES)[number]

/**
 * How much of the editor is about AI. `design` hides the AI features, `balanced` keeps them at
 * hand without putting them first, `ai` puts them first.
 */
export const WORKFLOW_FOCUSES = ['design', 'balanced', 'ai'] as const
export type WorkflowFocus = (typeof WORKFLOW_FOCUSES)[number]

/** Figma's Nudge amount: the arrow keys' step, and the step with Shift, in pixels. */
export interface NudgePreferences {
  small: number
  large: number
}

export interface AppPreferences {
  workflow: {
    focus: WorkflowFocus
    /**
     * An agent's new desktop screens get their tablet and phone versions as it finishes them. Off
     * until the person asks: they wait for one screen and get one. 0.2.1 stored this as
     * `autoResponsive`, on for everyone, so that value says nothing about what a person chose.
     */
    agentBreakpoints: boolean
    /** Screens an agent builds are linked into a prototype from their buttons and links. */
    autoPrototype: boolean
  }
  appearance: {
    animations: AnimationPreference
    /** Agents' edits show at once instead of animating in, whatever the rest of the app does. */
    reduceAgentAnimations: boolean
  }
  chat: {
    reasoningDisplay: ReasoningDisplay
    maxAgentSteps: number
    changePreviewSize: ChangePreviewSize
    /** How long one reply may run, for every agent of the chat. */
    runTimeLimit: RunTimeLimit
    /** Whether the view follows our AI agents while they work. */
    followAgents: boolean
  }
  version: 1
  recovery: {
    enabled: boolean
  }
  editing: {
    snapping: SnappingPreferences
    /** How far the arrow keys move layers, and with Shift, as Figma's Nudge amount. */
    nudge: NudgePreferences
    /** Figma's Keep tool selected after use: drawing does not go back to Move. */
    keepToolSelected: boolean
    /** Figma's Rename duplicated layers: a duplicate takes the next number. */
    renameDuplicates: boolean
    /** Figma's Set default properties, kept as the CSS of the look new shapes and texts take. */
    defaultProperties: DefaultPropertiesCSS
  }
  rendering: {
    canvasBackground: CanvasBackground
    /**
     * Whether artboards shown as pictures are drawn from what the browser painted, and a
     * document opened before shows its last first view while it is read.
     */
    instantPreviews: boolean
  }
  designCheck: DesignCheckPreferences
  onboarding: {
    aiSetup: AISetupState
    welcome: OnboardingStepState
    tour: OnboardingStepState
    role: OnboardingRole | null
    profile: OnboardingProfile
  }
  code: {
    defaultSource: DefaultCodeSource
  }
}

export const DEFAULT_APP_PREFERENCES: Readonly<AppPreferences> = {
  workflow: { focus: 'balanced', agentBreakpoints: false, autoPrototype: true },
  appearance: { animations: 'system', reduceAgentAnimations: false },
  chat: {
    reasoningDisplay: 'collapsed',
    maxAgentSteps: DEFAULT_AGENT_STEPS,
    changePreviewSize: 'medium',
    runTimeLimit: 'off',
    followAgents: true
  },
  version: 1,
  recovery: { enabled: true },
  editing: {
    snapping: { ...DEFAULT_SNAPPING_PREFERENCES },
    nudge: { small: 1, large: 10 },
    keepToolSelected: false,
    renameDuplicates: false,
    defaultProperties: { shape: null, text: null }
  },
  rendering: { canvasBackground: 'kalka', instantPreviews: true },
  // Markers on the canvas are the person's choice, from the View menu: off until they ask.
  designCheck: { showOnCanvas: false, preset: 'recommended', disabledRules: [] },
  onboarding: {
    aiSetup: 'pending',
    welcome: 'pending',
    tour: 'pending',
    role: null,
    profile: { job: null, company: '', position: '', teamSize: null, designs: [], source: null }
  },
  code: { defaultSource: 'html-css' }
}

const STORAGE_KEY = 'kalka:preferences:v1'
const designSchema = v.picklist(ONBOARDING_DESIGNS)

/** An object whose fields each fall back to their default, and that is all defaults when absent. */
function section<TEntries extends v.ObjectEntries>(entries: TEntries) {
  const schema = v.object(entries)
  return v.fallback(schema, () => v.parse(schema, {}))
}

const defaults = DEFAULT_APP_PREFERENCES
const snapping = defaults.editing.snapping
const nudgeAmountSchema = v.pipe(v.number(), v.finite(), v.minValue(0.01), v.maxValue(1000))
const cssDeclarationsSchema = v.record(v.string(), v.string())

/** Stored preferences, read field by field so one bad value keeps the rest. */
const appPreferencesSchema = section({
  workflow: section({
    focus: v.fallback(v.picklist(WORKFLOW_FOCUSES), defaults.workflow.focus),
    agentBreakpoints: v.fallback(v.boolean(), defaults.workflow.agentBreakpoints),
    autoPrototype: v.fallback(v.boolean(), defaults.workflow.autoPrototype)
  }),
  appearance: section({
    animations: v.fallback(v.picklist(ANIMATION_PREFERENCES), defaults.appearance.animations),
    reduceAgentAnimations: v.fallback(v.boolean(), defaults.appearance.reduceAgentAnimations)
  }),
  chat: section({
    reasoningDisplay: v.fallback(v.picklist(REASONING_DISPLAYS), defaults.chat.reasoningDisplay),
    maxAgentSteps: v.fallback(
      v.pipe(v.unknown(), v.transform(resolveAgentStepLimit)),
      defaults.chat.maxAgentSteps
    ),
    changePreviewSize: v.fallback(
      v.picklist(CHANGE_PREVIEW_SIZES),
      defaults.chat.changePreviewSize
    ),
    runTimeLimit: v.fallback(v.picklist(RUN_TIME_LIMITS), defaults.chat.runTimeLimit),
    followAgents: v.fallback(v.boolean(), defaults.chat.followAgents)
  }),
  version: v.fallback(v.literal(1), 1),
  recovery: section({ enabled: v.fallback(v.boolean(), defaults.recovery.enabled) }),
  editing: section({
    snapping: section({
      geometry: v.fallback(v.boolean(), snapping.geometry),
      objects: v.fallback(v.boolean(), snapping.objects),
      pixelGrid: v.fallback(v.boolean(), snapping.pixelGrid)
    }),
    nudge: section({
      small: v.fallback(nudgeAmountSchema, defaults.editing.nudge.small),
      large: v.fallback(nudgeAmountSchema, defaults.editing.nudge.large)
    }),
    keepToolSelected: v.fallback(v.boolean(), defaults.editing.keepToolSelected),
    renameDuplicates: v.fallback(v.boolean(), defaults.editing.renameDuplicates),
    defaultProperties: section({
      shape: v.fallback(v.nullable(cssDeclarationsSchema), null),
      text: v.fallback(v.nullable(cssDeclarationsSchema), null)
    })
  }),
  rendering: section({
    canvasBackground: v.fallback(
      v.picklist(CANVAS_BACKGROUNDS),
      defaults.rendering.canvasBackground
    ),
    instantPreviews: v.fallback(v.boolean(), defaults.rendering.instantPreviews)
  }),
  designCheck: section({
    showOnCanvas: v.fallback(v.boolean(), defaults.designCheck.showOnCanvas),
    preset: v.fallback(v.picklist(DESIGN_CHECK_PRESETS), defaults.designCheck.preset),
    disabledRules: v.fallback(
      v.pipe(
        v.array(v.unknown()),
        v.transform((rules) => uniq(rules.filter((rule) => typeof rule === 'string')))
      ),
      () => []
    )
  }),
  onboarding: section({
    aiSetup: v.fallback(v.picklist(AI_SETUP_STATES), defaults.onboarding.aiSetup),
    welcome: v.fallback(v.picklist(ONBOARDING_STEP_STATES), defaults.onboarding.welcome),
    tour: v.fallback(v.picklist(ONBOARDING_STEP_STATES), defaults.onboarding.tour),
    role: v.fallback(v.nullable(v.picklist(ONBOARDING_ROLES)), defaults.onboarding.role),
    profile: v.fallback(
      v.object({
        job: v.fallback(v.nullable(v.picklist(ONBOARDING_JOBS)), null),
        company: v.fallback(v.pipe(v.string(), v.maxLength(120)), ''),
        position: v.fallback(v.pipe(v.string(), v.maxLength(120)), ''),
        teamSize: v.fallback(v.nullable(v.picklist(ONBOARDING_TEAM_SIZES)), null),
        designs: v.fallback(
          v.pipe(
            v.array(v.unknown()),
            v.transform((items) =>
              uniq(items.filter((item): item is OnboardingDesign => v.is(designSchema, item)))
            )
          ),
          () => []
        ),
        source: v.fallback(v.nullable(v.picklist(ONBOARDING_SOURCES)), null)
      }),
      () => structuredClone(defaults.onboarding.profile)
    )
  }),
  code: section({
    defaultSource: v.fallback(v.picklist(CODE_SOURCES), defaults.code.defaultSource)
  })
})

/** Reads stored preferences, keeping every valid field and defaulting the rest. */
export function parseAppPreferences(value: unknown): AppPreferences {
  return v.parse(appPreferencesSchema, value)
}

const StoredJSON = v.pipe(v.string(), v.parseJson())

/**
 * Every read goes through the schema, including values another window writes: VueUse applies
 * `mergeDefaults` only on its first read, not on storage events, so a partial value from
 * elsewhere would otherwise reach the app as is.
 */
export const appPreferences = useLocalStorage<AppPreferences>(
  STORAGE_KEY,
  structuredClone(DEFAULT_APP_PREFERENCES),
  {
    serializer: {
      read: (raw) => {
        const parsed = v.safeParse(StoredJSON, raw)
        return parseAppPreferences(parsed.success ? parsed.output : undefined)
      },
      write: (value) => JSON.stringify(value)
    }
  }
)

/**
 * Changes stored preferences on a plain copy. The stored value is reactive: spreading it would
 * put its reactive proxies into what is stored, which `structuredClone` then cannot copy.
 */
export function editPreferences(edit: (draft: AppPreferences) => void): void {
  const draft = parseAppPreferences(toRaw(appPreferences.value))
  edit(draft)
  appPreferences.value = draft
}

export function updateAnimationPreference(animations: AnimationPreference): void {
  editPreferences((draft) => {
    draft.appearance.animations = animations
  })
}

export function updateReduceAgentAnimations(reduce: boolean): void {
  editPreferences((draft) => {
    draft.appearance.reduceAgentAnimations = reduce
  })
}

/** Whether the person works without AI, so the editor shows none of its AI features. */
export const aiHidden = computed(() => appPreferences.value.workflow.focus === 'design')

export function updateWorkflowFocus(focus: WorkflowFocus): void {
  editPreferences((draft) => {
    draft.workflow.focus = focus
  })
}

export function updateAgentBreakpoints(enabled: boolean): void {
  editPreferences((draft) => {
    draft.workflow.agentBreakpoints = enabled
  })
}

export function updateAutoPrototype(enabled: boolean): void {
  editPreferences((draft) => {
    draft.workflow.autoPrototype = enabled
  })
}

export function updateRecoveryEnabled(enabled: boolean): void {
  editPreferences((draft) => {
    draft.recovery.enabled = enabled
  })
}

export function updateAISetupState(aiSetup: AISetupState): void {
  updateOnboarding({ aiSetup })
}

export function updateOnboarding(changes: Partial<AppPreferences['onboarding']>): void {
  editPreferences((draft) => {
    Object.assign(draft.onboarding, changes)
  })
}

export function updateOnboardingProfile(changes: Partial<OnboardingProfile>): void {
  editPreferences((draft) => {
    Object.assign(draft.onboarding.profile, changes)
  })
}

export function updateDefaultCodeSource(defaultSource: DefaultCodeSource): void {
  editPreferences((draft) => {
    draft.code.defaultSource = defaultSource
  })
}

export function updateCanvasBackground(canvasBackground: CanvasBackground): void {
  editPreferences((draft) => {
    draft.rendering.canvasBackground = canvasBackground
  })
}

export function updateInstantPreviews(instantPreviews: boolean): void {
  editPreferences((draft) => {
    draft.rendering.instantPreviews = instantPreviews
  })
}

export function updateSnappingPreferences(changes: Partial<SnappingPreferences>): void {
  editPreferences((draft) => {
    Object.assign(draft.editing.snapping, changes)
  })
}

/** The CSS of the look Set default properties gives new shapes and texts; null when unset. */
export interface DefaultPropertiesCSS {
  shape: Record<string, string> | null
  text: Record<string, string> | null
}

export function updateEditingPreferences(
  changes: Partial<Omit<AppPreferences['editing'], 'snapping'>>
): void {
  editPreferences((draft) => {
    const { nudge, defaultProperties, ...rest } = changes
    Object.assign(draft.editing, rest)
    if (nudge) draft.editing.nudge = { ...nudge }
    if (defaultProperties) draft.editing.defaultProperties = structuredClone(defaultProperties)
  })
}

export function updateDesignCheckPreferences(changes: Partial<DesignCheckPreferences>): void {
  editPreferences((draft) => {
    const { disabledRules, ...rest } = changes
    Object.assign(draft.designCheck, rest)
    if (disabledRules) draft.designCheck.disabledRules = [...disabledRules]
  })
}
