import { useEventListener } from '@vueuse/core'

import type { Tool } from '@kalka/core/editor'

import type { EditorStore } from '@/app/editor/active-store'
import { isButtonActivation } from '@/app/shell/keyboard/focus'

/**
 * Holding Space turns any tool into the hand, and letting go gives the tool back, as does leaving
 * the window, where the release would not be heard. Returns what forgets the tool to give back,
 * for when another one is picked meanwhile.
 */
export function useSpaceHand(store: EditorStore, isTyping: () => boolean): () => void {
  let held: Tool | null = null

  function giveBack() {
    if (held) store.setTool(held)
    held = null
  }

  useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (event.code !== 'Space' || event.metaKey || event.ctrlKey || event.altKey) return
    if (isButtonActivation(event) || isTyping()) return
    event.preventDefault()
    const { activeTool } = store.state
    if (held || activeTool === 'HAND') return
    held = activeTool
    store.setTool('HAND')
  })
  useEventListener(window, 'keyup', ({ code }: KeyboardEvent) => {
    if (code === 'Space') giveBack()
  })
  useEventListener(window, 'blur', giveBack)

  return () => {
    held = null
  }
}
