import { useEventListener } from '@vueuse/core'
import { ref } from 'vue'

import { isButtonActivation, isEditing } from '@/app/shell/keyboard/focus'
import { keyOfCode } from '@/app/shell/keyboard/keymap'

/** Keys that move through the page or close it, which pressing keeps doing. */
const KEPT = new Set(['Tab', 'Escape'])

/** Whether focus is on something that moves with the arrows, such as the row of tabs. */
function movesFocus(event: KeyboardEvent): boolean {
  return (
    event.code.startsWith('Arrow') &&
    event.target instanceof Element &&
    event.target.closest('[role="tablist"]') !== null
  )
}

/**
 * The keys picked on the drawn keyboard, by clicking them or pressing them for real. Keys held
 * together are picked together, and the next press after letting go starts over. While something
 * is being typed, keys only write.
 */
export function useKeyPicking() {
  const picked = ref<ReadonlySet<string>>(new Set())
  const held = new Set<string>()

  function toggle(key: string) {
    const next = new Set(picked.value)
    if (!next.delete(key)) next.add(key)
    picked.value = next
  }

  function clear() {
    picked.value = new Set()
  }

  useEventListener(
    window,
    'keydown',
    (event) => {
      if (KEPT.has(event.code) || isEditing(event) || isButtonActivation(event)) return
      if (movesFocus(event)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.repeat) return
      held.add(keyOfCode(event.code))
      picked.value = new Set(held)
    },
    { capture: true }
  )
  useEventListener(
    window,
    'keyup',
    (event) => {
      const key = keyOfCode(event.code)
      held.delete(key)
      // A Mac sends no release for the keys pressed with Command.
      if (key === 'Meta') held.clear()
    },
    { capture: true }
  )
  useEventListener(window, 'blur', () => held.clear())

  return { picked, toggle, clear }
}
