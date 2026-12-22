import { omit } from 'es-toolkit'

import {
  createNodeAction,
  createPrototypeTransition,
  customEasing,
  type PrototypeAction,
  type PrototypeConditionalAction,
  type PrototypeEasing,
  type PrototypeEasingType,
  type PrototypeExpression,
  type PrototypeNavigation,
  type PrototypeNodeAction,
  type PrototypeReaction,
  type PrototypeTransitionType,
  type PrototypeTriggerType,
  type Variable
} from '@kalka/scene-graph'

/**
 * The edits of the Prototype tab's interaction editor, as plain functions: each takes an
 * interaction or an action and returns the one that replaces it, so a change is one undo step.
 */

/** What an action does, as Figma's action menu lists it. */
export type ActionKind = PrototypeNavigation | Exclude<PrototypeAction['type'], 'NODE'>

/** `INSTANT` stands for no transition. */
export type AnimationKind = PrototypeTransitionType | 'INSTANT'

export type ConditionBlock = PrototypeConditionalAction['blocks'][number]

export const kindOfAction = (action: PrototypeAction): ActionKind =>
  action.type === 'NODE' ? action.navigation : action.type

/** What the document offers an action that starts out. */
export interface ActionDefaults {
  variables: readonly Pick<Variable, 'id' | 'type'>[]
  collections: readonly { id: string; modes: readonly { modeId: string }[] }[]
  /** The first layer of the page that plays a video. */
  videoId: string | null
  /** Whether an action of this kind can go to that layer. */
  reaches: (kind: PrototypeNavigation, layerId: string) => boolean
}

/**
 * The condition a new If or Else if starts with: the first boolean variable is true, as in Figma,
 * or `true` in a file without one. It is then typed over.
 */
export function startingCondition(variables: ActionDefaults['variables']): PrototypeExpression {
  const flag = variables.find(({ type }) => type === 'BOOLEAN')
  const yes: PrototypeExpression = { type: 'VALUE', value: true }
  if (!flag) return yes
  return {
    type: 'EXPRESSION',
    operator: 'EQUALS',
    operands: [{ type: 'VARIABLE', variableId: flag.id }, yes]
  }
}

/**
 * `action` turned into another kind. Between kinds that go to a layer, the animation stays, and
 * so does the destination when the new kind can go there: Change to and Scroll to each have
 * destinations of their own.
 */
export function changeActionKind(
  action: PrototypeAction,
  kind: ActionKind,
  document: ActionDefaults
): PrototypeAction {
  switch (kind) {
    case 'BACK':
    case 'CLOSE':
      return { type: kind }
    case 'URL':
      return { type: kind, url: '', openInNewTab: true }
    case 'SET_VARIABLE':
      return { type: kind, variableId: null, value: null }
    case 'SET_VARIABLE_MODE': {
      const first = document.collections.at(0)
      return {
        type: kind,
        collectionId: first?.id ?? null,
        modeId: first?.modes.at(0)?.modeId ?? null
      }
    }
    case 'CONDITIONAL':
      return {
        type: kind,
        blocks: [{ condition: startingCondition(document.variables), actions: [] }]
      }
    case 'UPDATE_MEDIA_RUNTIME':
      return {
        type: kind,
        destinationId: document.videoId,
        mediaAction: 'TOGGLE_PLAY_PAUSE',
        amountToSkip: 5,
        newTimestamp: 0
      }
    default: {
      if (action.type !== 'NODE') return createNodeAction(null, kind)
      const { destinationId, transition } = action
      const kept = destinationId && document.reaches(kind, destinationId) ? destinationId : null
      return { ...createNodeAction(kept, kind), transition }
    }
  }
}

/** Plays the change with another animation; its easing and duration stay. */
export function changeAnimation(
  action: PrototypeNodeAction,
  kind: AnimationKind
): PrototypeNodeAction {
  if (kind === 'INSTANT') return { ...action, transition: null }
  const transition = action.transition ?? createPrototypeTransition()
  return { ...action, transition: { ...transition, type: kind } }
}

/** Custom bezier and Custom spring start from the easing chosen before, as in Figma. */
export function changeEasing(easing: PrototypeEasing, type: PrototypeEasingType): PrototypeEasing {
  if (type === 'CUSTOM_CUBIC_BEZIER' || type === 'CUSTOM_SPRING') return customEasing(easing, type)
  return { type, bezier: null, spring: null }
}

/** The first block is the If; a later one without a condition is the Else. */
export function isElseBlock(block: ConditionBlock, index: number): boolean {
  return index > 0 && block.condition === null
}

/** Adds an Else if ahead of the Else, which stays last. */
export function addElseIf(
  blocks: readonly ConditionBlock[],
  condition: PrototypeExpression
): ConditionBlock[] {
  const last = blocks.some(isElseBlock) ? blocks.length - 1 : blocks.length
  return blocks.toSpliced(last, 0, { condition, actions: [] })
}

/** Adds the Else, once. */
export function addElse(blocks: readonly ConditionBlock[]): ConditionBlock[] {
  return blocks.some(isElseBlock) ? [...blocks] : [...blocks, { condition: null, actions: [] }]
}

/** How long After delay waits until told otherwise, in seconds. */
const AFTER_DELAY = 0.8

/** Runs the interaction on another trigger, which starts with its own delay and time. */
export function changeTrigger(
  { trigger, actions }: PrototypeReaction,
  type: PrototypeTriggerType
): PrototypeReaction {
  return {
    trigger: {
      ...omit(trigger, ['mediaHitTime']),
      type,
      delay: type === 'AFTER_TIMEOUT' ? AFTER_DELAY : 0,
      ...(type === 'ON_MEDIA_HIT' && { mediaHitTime: 0 })
    },
    actions
  }
}

const MODIFIERS = [
  { code: 16, held: 'shiftKey' },
  { code: 17, held: 'ctrlKey' },
  { code: 18, held: 'altKey' },
  { code: 91, held: 'metaKey' }
] as const

type KeyPress = Pick<KeyboardEvent, 'keyCode' | (typeof MODIFIERS)[number]['held']>

/** The key codes of a key pressed with its modifiers, modifiers first, as `.fig` files keep them. */
export function pressedKeyCodes(event: KeyPress): number[] {
  const modifiers = MODIFIERS.filter(({ code, held }) => event[held] && code !== event.keyCode)
  return [...modifiers.map(({ code }) => code), event.keyCode]
}

const KEY_NAMES: ReadonlyMap<number, string> = new Map([
  [13, 'Enter'],
  [16, 'Shift'],
  [17, 'Ctrl'],
  [18, 'Alt'],
  [27, 'Esc'],
  [32, 'Space'],
  [37, '←'],
  [38, '↑'],
  [39, '→'],
  [40, '↓'],
  [91, 'Cmd']
])

export function keyCodesLabel(codes: readonly number[]): string {
  return codes.map((code) => KEY_NAMES.get(code) ?? String.fromCharCode(code)).join('+')
}
