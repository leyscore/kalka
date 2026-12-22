import { onClickOutside } from '@vueuse/core'
import { nextTick, ref, type Ref } from 'vue'

import { blurTarget } from '#vue/shared/dom-events'

export interface InlineRenameState<T extends string> {
  /** The item whose name is being edited, or null. */
  editingId: Ref<T | null>
  /** Shows the field for an item. */
  start: (id: T, currentName: string) => void
  /** Focuses the field and selects its text; use it as the field's template ref. */
  focusInput: (input: HTMLInputElement | null) => Promise<void>
  /** Closes the field and saves what it holds, unless that is empty or the same name. */
  commit: (id: T, eventOrInput: Event | HTMLInputElement) => void
  /** Closes the field and drops what was typed. */
  cancel: () => void
  /** Commits on Enter and cancels on Escape. */
  onKeydown: (e: KeyboardEvent) => void
}

/** Renaming in place, in lists and titles: one item at a time shows a text field for its name. */
export function useInlineRename<T extends string>(
  onCommit: (id: T, newName: string) => void
): InlineRenameState<T> {
  const editingId: Ref<T | null> = ref(null)
  let nameBefore = ''
  let field: HTMLInputElement | null = null
  let stopWatchingClicks: (() => void) | undefined

  /** Follows the field on screen. Some items take no focus, so a click on them blurs it here. */
  function follow(input: HTMLInputElement | null) {
    stopWatchingClicks?.()
    stopWatchingClicks = input ? onClickOutside(input, () => input.blur()) : undefined
    field = input
  }

  function close() {
    editingId.value = null
    follow(null)
  }

  return {
    editingId,
    start(id, currentName) {
      nameBefore = currentName
      editingId.value = id
    },
    async focusInput(input) {
      // Vue calls a function ref again on every render of the row.
      if (input === field) return
      follow(input)
      await nextTick()
      input?.focus()
      input?.select()
    },
    commit(id, eventOrInput) {
      const input = eventOrInput instanceof Event ? eventOrInput.target : eventOrInput
      if (editingId.value !== id || !(input instanceof HTMLInputElement)) return
      const name = input.value.trim()
      if (name && name !== nameBefore) onCommit(id, name)
      close()
    },
    cancel: close,
    onKeydown(event) {
      if (event.code === 'Enter') blurTarget(event)
      else if (event.code === 'Escape') close()
    }
  }
}
