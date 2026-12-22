import { useActiveElement } from '@vueuse/core'

import { useEditorCommands, useViewportKind } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { aiHidden } from '@/app/settings/preferences/store'
import { bindShortcuts } from '@/app/shell/keyboard/bind'
import { bindEditorClipboard } from '@/app/shell/keyboard/clipboard'
import { isInputElement } from '@/app/shell/keyboard/focus'
import { bindNudgeKeys } from '@/app/shell/keyboard/nudging'
import { useOpacityTyping } from '@/app/shell/keyboard/opacity'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { createEditorMenuActions } from '@/app/shell/menu/actions'

/** ⌘J: the agent's conversation, in its panel or, on a phone, in the drawer. */
function useAgentToggle(): () => void {
  const store = useEditorStore()
  const { isMobile } = useViewportKind()
  const { toggleAgent } = useLeftPanel()

  return () => {
    if (aiHidden.value) return
    if (!isMobile.value) {
      toggleAgent()
      return
    }
    const { state } = store
    state.activeRibbonTab = state.activeRibbonTab === 'ai' ? 'panels' : 'ai'
    if (state.mobileDrawerSnap === 'closed') state.mobileDrawerSnap = 'half'
  }
}

/** The editor's keyboard: its shortcuts, the arrows that nudge, and the clipboard's keys. */
export function useKeyboard(): void {
  const store = useEditorStore()
  const commands = useEditorCommands()
  const focused = useActiveElement({ triggerOnRemoval: true })

  bindEditorClipboard(store)
  bindNudgeKeys(store)
  bindShortcuts(
    {
      store,
      menu: createEditorMenuActions(store),
      runCommand: commands.runCommand,
      toggleAgent: useAgentToggle(),
      typeOpacity: useOpacityTyping(store, commands)
    },
    () => isInputElement(focused.value)
  )
}
