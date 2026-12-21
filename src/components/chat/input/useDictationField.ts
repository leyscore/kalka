import { computed, shallowRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import type { DictationFailure } from '@/app/ai/dictation/types'
import { useDictation } from '@/app/ai/dictation/use'

import { writeField, type MessageField } from './field'
import { useHoldToTalk } from './useHoldToTalk'

/** Why dictation stopped, or that there is no way to dictate here yet. */
export type DictationProblem = DictationFailure | 'unavailable'

/** Two pieces of a sentence, with a space between them unless one is already there. */
function join(left: string, right: string): string {
  const glued = !left || !right || /\s$/.test(left) || /^\s/.test(right)
  return glued ? left + right : `${left} ${right}`
}

/**
 * Dictation into the message field: words land where the caret was, in place of the selection,
 * and wait there to be read and sent by hand.
 */
export function useDictationField(field: MessageField, enabled: () => boolean) {
  const { locale } = useI18n()
  /** What the field held on each side of the words being said. */
  let around = { left: '', right: '' }
  /** Shown in the field itself until dictation starts again or the person types. */
  const problem = shallowRef<DictationProblem | null>(null)

  function hear(words: string, settled = false) {
    const spoken = join(around.left, words)
    const text = words ? join(spoken, around.right) : around.left + around.right
    writeField(field, text, settled ? spoken.length : undefined)
  }
  const dictation = useDictation({
    lang: () => navigator.language || locale.value,
    onText: (words) => hear(words),
    onEnd: (words) => hear(words, true),
    onError(failure) {
      hear('')
      problem.value = failure
    }
  })

  function start() {
    const text = field.text.value
    const from = field.element.value?.selectionStart ?? text.length
    const to = field.element.value?.selectionEnd ?? from
    around = { left: text.slice(0, from), right: text.slice(to) }
    problem.value = null
    void dictation.start()
  }
  const hold = useHoldToTalk({
    ready: () => enabled() && !dictation.active.value && !field.text.value.trim(),
    start,
    stop: dictation.stop,
    typeSpace: () => (field.text.value += ' ')
  })
  watch(field.text, () => (problem.value = null))

  return {
    active: dictation.active,
    state: dictation.state,
    /** macOS keeps its own model and says nothing of how far its download is. */
    measured: computed(() => dictation.engine.value !== 'system'),
    problem,
    hold,
    start,
    toggle: () => (dictation.active.value ? dictation.stop() : start()),
    cancel: dictation.cancel
  }
}
