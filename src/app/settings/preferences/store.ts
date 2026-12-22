import { useLocalStorage } from '@vueuse/core'
import { attempt } from 'es-toolkit'
import { computed, toRaw } from 'vue'

import { onlyLookedBefore } from './earlier-access'
import { parseAppPreferences, type AppPreferences } from './schema'

export * from './choices'
export * from './schema'

const PREFERENCES_KEY = 'kalka:preferences:v1'

type Group = Exclude<keyof AppPreferences, 'version'>
type Editing = Omit<AppPreferences['editing'], 'snapping'>

const readJSON = (text: string): unknown => attempt((): unknown => JSON.parse(text))[1]

/** What is stored under a key, as it is. */
const storedAt = (key: string): unknown =>
  useLocalStorage<unknown>(key, null, {
    serializer: { read: readJSON, write: JSON.stringify },
    writeDefaults: false
  }).value

// Looked at first: the preferences of whoever has none are stored as soon as they are read.
const onlyLooks = onlyLookedBefore(storedAt(PREFERENCES_KEY), storedAt('kalka:ai-model-settings'))

/**
 * The person's preferences, on this device. Reading goes through the schema each time, as another
 * window, or another version of Kalka, may have written something else.
 */
export const appPreferences = useLocalStorage<AppPreferences>(
  PREFERENCES_KEY,
  parseAppPreferences({}),
  {
    serializer: {
      read: (text) => parseAppPreferences(readJSON(text)),
      write: (preferences) => JSON.stringify(preferences)
    }
  }
)

/**
 * Changes a plain copy of the preferences, then stores it. The stored one is reactive: copying
 * from it field by field would store its proxies, which `structuredClone` then refuses.
 */
export function editPreferences(edit: (draft: AppPreferences) => void): void {
  const draft = parseAppPreferences(toRaw(appPreferences.value))
  edit(draft)
  appPreferences.value = draft
}

if (onlyLooks) editPreferences(({ chat }) => (chat.access = 'read'))

function setter<Of extends Group, Name extends keyof AppPreferences[Of]>(group: Of, name: Name) {
  return (value: AppPreferences[Of][Name]): void => {
    editPreferences((draft) => {
      draft[group][name] = value
    })
  }
}

export const updateWorkflowFocus = setter('workflow', 'focus')
export const updateAgentBreakpoints = setter('workflow', 'agentBreakpoints')
export const updateAutoPrototype = setter('workflow', 'autoPrototype')
export const updateAnimationPreference = setter('appearance', 'animations')
export const updateReduceAgentAnimations = setter('appearance', 'reduceAgentAnimations')
export const updateRecoveryEnabled = setter('recovery', 'enabled')
export const updateCanvasBackground = setter('rendering', 'canvasBackground')
export const updateInstantPreviews = setter('rendering', 'instantPreviews')
export const updateCompactLayers = setter('rendering', 'compactLayers')
export const updateDefaultCodeSource = setter('code', 'defaultSource')
export const updateAISetupState = setter('onboarding', 'aiSetup')

export function updateOnboarding(changes: Partial<AppPreferences['onboarding']>): void {
  editPreferences(({ onboarding }) => Object.assign(onboarding, changes))
}

export function updateOnboardingProfile(
  changes: Partial<AppPreferences['onboarding']['profile']>
): void {
  editPreferences(({ onboarding }) => Object.assign(onboarding.profile, changes))
}

export function updateSnappingPreferences(
  changes: Partial<AppPreferences['editing']['snapping']>
): void {
  editPreferences(({ editing }) => Object.assign(editing.snapping, changes))
}

export function updateEditingPreferences({
  nudge,
  defaultProperties,
  ...choices
}: Partial<Editing>): void {
  editPreferences(({ editing }) => {
    Object.assign(editing, choices)
    // Copies, so that what the caller changes later does not change what is stored.
    if (nudge) editing.nudge = { ...nudge }
    if (defaultProperties) editing.defaultProperties = structuredClone(defaultProperties)
  })
}

export function updateDesignCheckPreferences({
  disabledRules,
  ...choices
}: Partial<AppPreferences['designCheck']>): void {
  editPreferences(({ designCheck }) => {
    Object.assign(designCheck, choices)
    if (disabledRules) designCheck.disabledRules = [...disabledRules]
  })
}

/** Whether the person works without AI, so the editor shows none of its AI features. */
export const aiHidden = computed(() => appPreferences.value.workflow.focus === 'design')
