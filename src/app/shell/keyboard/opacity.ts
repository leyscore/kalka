import { useTimeoutFn } from '@vueuse/core'

import { opacityFromBuffer } from '@kalka/core/editor'
import type { useEditorCommands } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'

/** How long after a digit the next one still completes the same opacity. */
const TYPING_PAUSE_MS = 800

/**
 * Typing an opacity on the selection, as in Figma: 5 sets 50%, 5 then 2 sets 52%. The digits typed
 * together make one undo step, and another selection starts over.
 */
export function useOpacityTyping(
  store: EditorStore,
  { runCommand, setOpacityTarget }: ReturnType<typeof useEditorCommands>
): (digit: string) => void {
  let typed: { digits: string; layers: string; undoKey: string } | null = null
  const { start: forgetSoon } = useTimeoutFn(
    () => {
      typed = null
    },
    TYPING_PAUSE_MS,
    { immediate: false }
  )

  return (digit) => {
    const { selectedIds } = store.state
    if (selectedIds.size === 0) return
    const layers = [...selectedIds].sort().join(' ')
    const going = typed?.layers === layers ? typed : null
    typed = {
      layers,
      digits: `${going?.digits ?? ''}${digit}`.slice(-3),
      undoKey: going?.undoKey ?? crypto.randomUUID()
    }
    setOpacityTarget(opacityFromBuffer(typed.digits), typed.undoKey)
    runCommand('selection.setOpacity')
    forgetSoon()
  }
}
