import { uniq } from 'es-toolkit'
import * as v from 'valibot'

import { DEFAULT_SNAPPING_PREFERENCES } from '@kalka/core/editor'

import { resolveAgentStepLimit } from '@/app/ai/chat/step-limit'

import {
  AGENT_ACCESS,
  AGENTS_AT_ONCE,
  ANIMATION_PREFERENCES,
  CANVAS_BACKGROUNDS,
  CHANGE_PREVIEW_SIZES,
  CODE_SOURCES,
  DESIGN_CHECK_PRESETS,
  DICTATION_ENGINES,
  ONBOARDING_DESIGNS,
  ONBOARDING_JOBS,
  ONBOARDING_ROLES,
  ONBOARDING_SOURCES,
  ONBOARDING_STEP_STATES,
  ONBOARDING_TEAM_SIZES,
  REASONING_DISPLAYS,
  REFERENCE_LIBRARIES,
  RUN_TIME_LIMITS,
  WEB_ACCESS,
  WORKFLOW_FOCUSES
} from './choices'

// Every field below says what it holds and what stands in for a value that is missing or unusable,
// so one bad value never costs the person the others.

const flag = (initial: boolean) => v.fallback(v.boolean(), initial)

const choice = <const Options extends readonly string[]>(
  options: Options,
  initial: Options[number]
) => v.fallback(v.picklist(options), initial)

/** A question the person may leave unanswered. */
const answer = <const Options extends readonly string[]>(options: Options) =>
  v.fallback(v.nullable(v.picklist(options)), null)

const shortText = v.fallback(v.pipe(v.string(), v.maxLength(120)), '')

/** A list that keeps each usable item once. */
const listOf = <Item extends v.GenericSchema>(item: Item) =>
  v.fallback(
    v.pipe(
      v.array(v.unknown()),
      v.transform((stored) =>
        uniq(stored.filter((entry): entry is v.InferOutput<Item> => v.is(item, entry)))
      )
    ),
    () => []
  )

const pixels = (initial: number) =>
  v.fallback(v.pipe(v.number(), v.finite(), v.minValue(0.01), v.maxValue(1000)), initial)

const declarations = v.fallback(v.nullable(v.record(v.string(), v.string())), null)

/** Fields kept together; without them, each one starts as it would alone. */
function group<Fields extends v.ObjectEntries>(fields: Fields) {
  const whole = v.object(fields)
  return v.fallback(whole, () => v.parse(whole, {}))
}

const appPreferencesSchema = group({
  version: v.fallback(v.literal(1), 1),
  workflow: group({
    focus: choice(WORKFLOW_FOCUSES, 'balanced'),
    /**
     * An agent's new desktop screens get their tablet and phone versions as it finishes them. Off
     * until the person asks: they wait for one screen and get one. 0.2.1 stored this as
     * `autoResponsive`, on for everyone, so that value says nothing about what a person chose.
     */
    agentBreakpoints: flag(false),
    /** Screens an agent builds are linked into a prototype from their buttons and links. */
    autoPrototype: flag(true)
  }),
  appearance: group({
    animations: choice(ANIMATION_PREFERENCES, 'system'),
    /** Agents' edits show at once instead of animating in, whatever the rest of the app does. */
    reduceAgentAnimations: flag(false)
  }),
  chat: group({
    /** Only the person changes these two: `settings/automation.ts` must not offer them. */
    access: choice(AGENT_ACCESS, 'ask'),
    web: choice(WEB_ACCESS, 'ask'),
    /** Each one costs its own tokens, so agents do not get to raise it either. */
    agentsAtOnce: v.fallback(v.picklist(AGENTS_AT_ONCE), 3),
    /**
     * Claude Code and Codex bring the person's own skills, and the agents they start, to the chat.
     * Off until asked: each is described to the model at every call, and a design uses none.
     */
    agentOwnSkills: flag(false),
    /** Where the agent looks for references before the others. */
    firstLibrary: choice(REFERENCE_LIBRARIES, 'inspo'),
    reasoningDisplay: choice(REASONING_DISPLAYS, 'collapsed'),
    maxAgentSteps: v.fallback(
      v.pipe(v.unknown(), v.transform(resolveAgentStepLimit)),
      resolveAgentStepLimit(undefined)
    ),
    changePreviewSize: choice(CHANGE_PREVIEW_SIZES, 'medium'),
    /** For every agent of the chat. */
    runTimeLimit: choice(RUN_TIME_LIMITS, 'off'),
    /** The view goes where our AI agents work. */
    followAgents: flag(true)
  }),
  /** Only the person changes it: it decides whether their voice leaves the computer. */
  dictation: group({ engine: choice(DICTATION_ENGINES, 'auto') }),
  recovery: group({ enabled: flag(true) }),
  editing: group({
    snapping: group({
      geometry: flag(DEFAULT_SNAPPING_PREFERENCES.geometry),
      objects: flag(DEFAULT_SNAPPING_PREFERENCES.objects),
      pixelGrid: flag(DEFAULT_SNAPPING_PREFERENCES.pixelGrid)
    }),
    /** Figma's Nudge amount: the arrow keys' step, and the step with Shift, in pixels. */
    nudge: group({ small: pixels(1), large: pixels(10) }),
    /** Figma's Keep tool selected after use: drawing does not go back to Move. */
    keepToolSelected: flag(false),
    /** Figma's Rename duplicated layers: a duplicate takes the next number. */
    renameDuplicates: flag(false),
    /** Figma's Set default properties, kept as the CSS of the look new shapes and texts take. */
    defaultProperties: group({ shape: declarations, text: declarations })
  }),
  rendering: group({
    canvasBackground: choice(CANVAS_BACKGROUNDS, 'kalka'),
    /**
     * Whether artboards shown as pictures are drawn from what the browser painted, and a
     * document opened before shows its last first view while it is read.
     */
    instantPreviews: flag(true),
    /**
     * Whether the layers of large documents that no one edits stay in the engine's memory
     * instead of being objects, in documents opened from then on.
     */
    compactLayers: flag(true)
  }),
  designCheck: group({
    /** Markers on layers are the person's choice, from the View menu: off until they ask. */
    showOnCanvas: flag(false),
    preset: choice(DESIGN_CHECK_PRESETS, 'recommended'),
    /** Rules left out of the preset. */
    disabledRules: listOf(v.string())
  }),
  onboarding: group({
    /** The AI setup counts as done once finished or skipped. */
    aiSetup: choice(ONBOARDING_STEP_STATES, 'pending'),
    welcome: choice(ONBOARDING_STEP_STATES, 'pending'),
    tour: choice(ONBOARDING_STEP_STATES, 'pending'),
    role: answer(ONBOARDING_ROLES),
    /** What the welcome asked about the person; every answer is optional and stays on this device. */
    profile: group({
      job: answer(ONBOARDING_JOBS),
      company: shortText,
      position: shortText,
      teamSize: answer(ONBOARDING_TEAM_SIZES),
      designs: listOf(v.picklist(ONBOARDING_DESIGNS)),
      source: answer(ONBOARDING_SOURCES)
    })
  }),
  code: group({ defaultSource: choice(CODE_SOURCES, 'html-css') })
})

export type AppPreferences = v.InferOutput<typeof appPreferencesSchema>
export type NudgePreferences = AppPreferences['editing']['nudge']
/** The CSS of the look Set default properties gives new shapes and texts; null when unset. */
export type DefaultPropertiesCSS = AppPreferences['editing']['defaultProperties']

/** Makes preferences of whatever was stored: a plain copy, with every field usable. */
export function parseAppPreferences(stored: unknown): AppPreferences {
  return v.parse(appPreferencesSchema, stored)
}

export const DEFAULT_APP_PREFERENCES: Readonly<AppPreferences> = parseAppPreferences({})
