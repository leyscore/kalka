import { computed } from 'vue'

import type { BehaviourKind, InteractionState } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

/** The message that names each control; its description is the same message plus `Description`. */
const KIND = {
  accordion: 'behaviourAccordion',
  button: 'behaviourButton',
  checkbox: 'behaviourCheckbox',
  collapsible: 'behaviourCollapsible',
  numberField: 'behaviourNumberField',
  progress: 'behaviourProgress',
  radio: 'behaviourRadio',
  radioGroup: 'behaviourRadioGroup',
  slider: 'behaviourSlider',
  switch: 'behaviourSwitch',
  tabs: 'behaviourTabs',
  textarea: 'behaviourTextarea',
  textField: 'behaviourTextField',
  toggle: 'behaviourToggle',
  toggleGroup: 'behaviourToggleGroup'
} as const satisfies Record<BehaviourKind, string>

const STATE = {
  disabled: 'behaviourStateDisabled',
  focus: 'behaviourStateFocus',
  hover: 'behaviourStateHover',
  pressed: 'behaviourStatePressed',
  rest: 'behaviourStateRest'
} as const satisfies Record<InteractionState, string>

const PART = new Map([
  ['content', 'behaviourContent'],
  ['decrement', 'behaviourDecrement'],
  ['increment', 'behaviourIncrement'],
  ['indicator', 'behaviourIndicator'],
  ['items', 'behaviourItems'],
  ['list', 'behaviourList'],
  ['panels', 'behaviourPanels'],
  ['range', 'behaviourRange'],
  ['thumb', 'behaviourThumb'],
  ['track', 'behaviourTrack'],
  ['trigger', 'behaviourTrigger']
] as const)

const VALUE = new Map([
  ['disabled', 'behaviourDisabled'],
  ['filled', 'behaviourFilled'],
  ['open', 'behaviourOpen'],
  ['text', 'behaviourText'],
  ['value', 'behaviourValue']
] as const)

/** Controls whose main value people know by another name than Value. */
const MAIN_VALUE = new Map<
  BehaviourKind,
  'behaviourChecked' | 'behaviourPressed' | 'behaviourText'
>([
  ['checkbox', 'behaviourChecked'],
  ['radio', 'behaviourChecked'],
  ['switch', 'behaviourChecked'],
  ['toggle', 'behaviourPressed'],
  ['textarea', 'behaviourText'],
  ['textField', 'behaviourText']
])

/** The message of an id a file may hold, which need not be one this version knows. */
function lookUp<Message>(messages: ReadonlyMap<string, Message>, id: string) {
  return messages.get(id)
}

/** What the panel calls each control, its values and parts, and the interaction states. */
export function useBehaviourLabels() {
  const { panels } = useI18n()
  return computed(() => {
    const messages = panels.value
    return {
      kind: (kind: BehaviourKind) => ({
        label: messages[KIND[kind]],
        description: messages[`${KIND[kind]}Description`]
      }),
      part(id: string) {
        const message = lookUp(PART, id)
        return message ? messages[message] : id
      },
      state: (state: InteractionState) => messages[STATE[state]],
      valueOf(kind: BehaviourKind, id: string) {
        const message = (id === 'value' && MAIN_VALUE.get(kind)) || lookUp(VALUE, id)
        return message ? messages[message] : id
      }
    }
  })
}

export type BehaviourLabels = ReturnType<typeof useBehaviourLabels>['value']
