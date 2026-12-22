import type { VariableCollection } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import {
  CONDITION_KINDS,
  isAutomaticCondition,
  parseModeCondition,
  type ConditionKind,
  type ModeCondition
} from '@/app/editor/tokens/conditions'
import { manualModeSelector, modeAttributeText } from '@/app/editor/tokens/list'

const KIND_MESSAGES = {
  manual: 'conditionManual',
  dark: 'conditionDark',
  light: 'conditionLight',
  contrast: 'conditionContrast',
  'reduced-motion': 'conditionReducedMotion',
  'screen-narrower': 'conditionScreenNarrower',
  'screen-wider': 'conditionScreenWider',
  'container-narrower': 'conditionContainerNarrower',
  'container-wider': 'conditionContainerWider',
  custom: 'conditionCustom'
} as const satisfies Record<ConditionKind, string>

/** When a mode applies, in one line; `code` tells CSS from words, which take another font. */
export interface ConditionSummary {
  text: string
  code: boolean
}

/** Says when a mode applies, the same way in the list's header and in the inspector. */
export function useConditionText() {
  const { variables: messages } = useI18n()
  const kindName = (kind: ConditionKind) => messages.value[KIND_MESSAGES[kind]]

  return {
    kindOptions: () => CONDITION_KINDS.map((kind) => ({ value: kind, label: kindName(kind) })),

    /** Nothing for the default mode, which always applies. */
    summary(collection: VariableCollection, modeId: string): ConditionSummary | undefined {
      if (modeId === collection.defaultModeId) return undefined
      const mode = collection.modes.find((candidate) => candidate.modeId === modeId)
      const condition = parseModeCondition(mode?.condition)
      if (condition.kind === 'custom') return { text: condition.css, code: true }
      if (condition.kind === 'manual')
        return { text: manualModeSelector(collection, modeId) ?? '', code: true }
      const name = kindName(condition.kind)
      return { text: 'width' in condition ? `${name} ${condition.width}px` : name, code: false }
    },

    /** What to do for the mode to apply, on the canvas and in code. */
    hint(collection: VariableCollection, modeId: string, condition: ModeCondition): string {
      if (isAutomaticCondition(condition)) return messages.value.conditionAutomaticHint
      if (condition.kind !== 'manual') return messages.value.conditionHint
      const attribute = modeAttributeText(collection, modeId)
      return messages.value.conditionManualHint({ attribute })
    }
  }
}
