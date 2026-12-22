// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toJsonSchema as toJSONSchema } from '@valibot/to-json-schema'
import * as v from 'valibot'

import { allRules } from '@kalka/core/lint'
import { AVAILABLE_LOCALES, locale, setLocale } from '@kalka/vue'

import { agentStepLimitSchema } from '@/app/ai/chat/step-limit'
import { chatThinkingLevel } from '@/app/ai/chat/thinking'
import {
  designModelProfile,
  designModelProfiles,
  isACPModelProfile,
  setModelRoleAssignment
} from '@/app/ai/models'
import { THINKING_LEVELS } from '@/app/ai/models/shape'
import type { AIModelProfile } from '@/app/ai/models/types'
import { APP_THEMES, getAppTheme, setAppTheme } from '@/app/shell/theme'

import { applySnappingPreferences, setDesignIssuesOnCanvas } from './preferences/apply'
import {
  ANIMATION_PREFERENCES,
  appPreferences,
  CANVAS_BACKGROUNDS,
  CHANGE_PREVIEW_SIZES,
  CODE_SOURCES,
  DESIGN_CHECK_PRESETS,
  editPreferences,
  parseAppPreferences,
  REASONING_DISPLAYS,
  RUN_TIME_LIMITS,
  updateDesignCheckPreferences
} from './preferences/store'

/** A group where a client names only what it wants changed, and nothing Kalka does not know. */
const changes = <Fields extends v.ObjectEntries>(fields: Fields) =>
  v.partial(v.strictObject(fields))

/**
 * Everything a client (the CLI, an MCP agent) may change while the app runs. The AI group picks
 * among models the person already set up. Their keys, addresses, MCP connections, storage and
 * tool access are left out, so that an agent can neither read a secret nor let itself in further.
 */
const patchSchema = changes({
  appearance: changes({
    theme: v.picklist(APP_THEMES),
    language: v.picklist(AVAILABLE_LOCALES),
    animations: v.picklist(ANIMATION_PREFERENCES),
    reduceAgentAnimations: v.boolean()
  }),
  editing: changes({
    snapping: changes({ geometry: v.boolean(), objects: v.boolean(), pixelGrid: v.boolean() })
  }),
  rendering: changes({
    canvasBackground: v.picklist(CANVAS_BACKGROUNDS),
    instantPreviews: v.boolean(),
    compactLayers: v.boolean()
  }),
  recovery: changes({ enabled: v.boolean() }),
  chat: changes({
    reasoningDisplay: v.picklist(REASONING_DISPLAYS),
    maxAgentSteps: agentStepLimitSchema,
    changePreviewSize: v.picklist(CHANGE_PREVIEW_SIZES),
    runTimeLimit: v.picklist(RUN_TIME_LIMITS),
    followAgents: v.boolean()
  }),
  ai: changes({
    /** The model the chat designs with, by ID or by name. */
    designModel: v.pipe(v.string(), v.nonEmpty()),
    /** How much the chat's next message has it think. */
    thinkingLevel: v.picklist(THINKING_LEVELS)
  }),
  code: changes({ defaultSource: v.picklist(CODE_SOURCES) }),
  designCheck: changes({
    showOnCanvas: v.boolean(),
    preset: v.picklist(DESIGN_CHECK_PRESETS),
    disabledRules: v.array(v.picklist(Object.keys(allRules)))
  })
})

type Patch = v.InferOutput<typeof patchSchema>
export type AutomationSettings = ReturnType<typeof readAutomationSettings>

/** What a client sees: a plain copy, which later changes leave as it is. */
export function readAutomationSettings() {
  const { appearance, editing, rendering, recovery, chat, code, designCheck } = parseAppPreferences(
    appPreferences.value
  )
  return {
    appearance: { theme: getAppTheme(), language: locale.get(), ...appearance },
    editing,
    rendering,
    recovery,
    chat,
    ai: {
      designModel: designModelProfile.value?.id ?? null,
      thinkingLevel: chatThinkingLevel.value
    },
    code,
    designCheck
  }
}

function refuse(path: string | null, reason: string): never {
  throw new Error(`Invalid settings${path ? ` at "${path}"` : ''}: ${reason}`)
}

function readPatch(input: unknown): Patch {
  const { success, output, issues } = v.safeParse(patchSchema, input)
  return success ? output : refuse(v.getDotPath(issues[0]), issues[0].message)
}

/** The model a client means. A name will do as long as no other model has it. */
function findDesignModel(wanted: string): AIModelProfile {
  const models = designModelProfiles()
  const identified = models.find(({ id }) => id === wanted)
  if (identified) return identified

  const plain = (name: string) => name.trim().toLowerCase()
  const named = models.filter(({ name }) => plain(name) === plain(wanted))
  if (named.length === 1) return named[0]
  return refuse(
    'ai.designModel',
    named.length === 0
      ? `No model profile that can design is named "${wanted}"; list them with "kalka settings list"`
      : `Several model profiles are named "${wanted}"; use the profile ID`
  )
}

/** Finds what the AI changes need, and answers how to make them once all the others are fine. */
function prepareAI({ designModel, thinkingLevel }: NonNullable<Patch['ai']>): () => void {
  const chosen = designModel === undefined ? null : findDesignModel(designModel)
  if (thinkingLevel !== undefined) {
    const model = chosen ?? designModelProfile.value
    if (!model) return refuse('ai.thinkingLevel', 'No Design model is set up')
    if (isACPModelProfile(model)) {
      return refuse(
        'ai.thinkingLevel',
        `"${model.name}" is an agent that chooses its own reasoning`
      )
    }
  }
  return () => {
    if (chosen) setModelRoleAssignment('design', chosen.id)
    if (thinkingLevel === undefined) return
    // The model keeps it for later chats, and the composer has it for the next message.
    if (designModelProfile.value) designModelProfile.value.thinkingLevel = thinkingLevel
    chatThinkingLevel.value = thinkingLevel
  }
}

/** Makes the changes a client asks for, or none of them and says why. */
export function updateAutomationSettings(input: unknown): AutomationSettings {
  const { appearance = {}, editing, designCheck = {}, ai = {}, ...asStored } = readPatch(input)
  const changeAI = prepareAI(ai)

  const { theme, language, ...motion } = appearance
  if (theme) setAppTheme(theme)
  if (language) setLocale(language)
  editPreferences((draft) => {
    Object.assign(draft.appearance, motion)
    for (const group of ['rendering', 'recovery', 'chat', 'code'] as const) {
      Object.assign(draft[group], asStored[group])
    }
  })

  // These two also show in open files or in the desktop app's menu.
  if (editing?.snapping) applySnappingPreferences(editing.snapping)
  const { showOnCanvas, ...check } = designCheck
  updateDesignCheckPreferences(check)
  if (showOnCanvas !== undefined) setDesignIssuesOnCanvas(showOnCanvas)

  changeAI()
  return readAutomationSettings()
}

/** One setting a client can change: what it is now, and what it can be. */
export interface AutomationSettingEntry {
  key: string
  value: unknown
  type: 'boolean' | 'choice' | 'choices' | 'integer'
  /** What a `choice` can be, or what a `choices` list can hold. */
  values?: readonly unknown[]
  /** Names for the values that are IDs. */
  labels?: Record<string, string>
  min?: number
  max?: number
}

type Accepted = Omit<AutomationSettingEntry, 'key' | 'value'>
type JSONSchema = ReturnType<typeof toJSONSchema>

function accepts({ type, enum: values, items, minimum, maximum }: JSONSchema): Accepted {
  if (type === 'boolean') return { type, values: [true, false] }
  if (type === 'integer') return { type, min: minimum, max: maximum }
  if (type === 'array' && typeof items === 'object' && 'enum' in items) {
    return { type: 'choices', values: items.enum }
  }
  return { type: 'choice', values }
}

/** The one setting whose choices are the person's own: the models they set up. */
function designModelChoices(): Accepted {
  const models = designModelProfiles()
  return {
    type: 'choice',
    values: models.map(({ id }) => id),
    labels: Object.fromEntries(models.map(({ id, name }) => [id, name]))
  }
}

/** Goes through the schema and the settings side by side, down to each single setting. */
function listEntries(schema: JSONSchema, value: unknown, path: string[]): AutomationSettingEntry[] {
  if (!schema.properties) {
    const key = path.join('.')
    return [{ key, value, ...(key === 'ai.designModel' ? designModelChoices() : accepts(schema)) }]
  }
  return Object.entries(schema.properties).flatMap(([name, inner]) =>
    typeof inner === 'object' && typeof value === 'object' && value !== null
      ? listEntries(inner, Reflect.get(value, name), [...path, name])
      : []
  )
}

/** Every setting `updateAutomationSettings` takes, for clients to choose from. */
export function listAutomationSettings(): AutomationSettingEntry[] {
  return listEntries(toJSONSchema(patchSchema), readAutomationSettings(), [])
}
