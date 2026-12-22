import { injectPopoverRootContext } from 'reka-ui'
import { ref, watch, type Ref } from 'vue'

import { useTokensPanel } from '@/components/variables/useTokensPanel'

/**
 * What is typed in a field, kept apart from the document until the field is left, so that typing
 * a word is one undo step. The stored text comes back when it changes by any other way. A
 * number field hands back numbers, which must stay so: as text, `1.0` would lose its end.
 */
export function useDraft<Typed extends string | number = string>(
  stored: () => string,
  commit: (text: string) => string | undefined
) {
  const panel = useTokensPanel()
  /** A popover closes when the keyboard goes elsewhere, and there may be more to set in it. */
  const inPopover = injectPopoverRootContext(null) !== null
  const draft: Ref<string | Typed> = ref(stored())
  watch(stored, (text) => {
    draft.value = text
  })

  return {
    draft,
    /** `commit` returns the text to show when that is not what was typed. */
    save() {
      draft.value = commit(String(draft.value)) ?? draft.value
    },
    /** For Enter: leaving the field saves it, and undo then reaches the document from the list. */
    leave({ target }: Event) {
      if (target instanceof HTMLElement) target.blur()
      if (!inPopover) panel.focusList()
    }
  }
}
