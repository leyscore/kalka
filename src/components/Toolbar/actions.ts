import { computed, type Component } from 'vue'
import IconToBack from '~icons/hugeicons/arrow-down-to-line'
import IconToFront from '~icons/hugeicons/arrow-up-to-line'
import IconPaste from '~icons/hugeicons/clipboard'
import IconCopy from '~icons/hugeicons/copy'
import IconDuplicate from '~icons/hugeicons/copy-plus'
import IconDelete from '~icons/hugeicons/delete-02'
import IconGroup from '~icons/hugeicons/group'
import IconLock from '~icons/hugeicons/lock'
import IconCut from '~icons/hugeicons/scissors'
import IconUngroup from '~icons/hugeicons/ungroup'

import { useEditorCommands, useMenuMessages, type EditorCommandId } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'

export interface ToolbarAction {
  icon: Component
  label: string
  run: () => void
}

/** What a phone's toolbar offers beside the tools: the clipboard, then stacking and grouping. */
export function useToolbarActions() {
  const store = useEditorStore()
  const { commands } = useEditorCommands()
  const messages = useMenuMessages()

  function command(
    id: EditorCommandId,
    icon: Component,
    label = commands[id].label
  ): ToolbarAction {
    return { icon, label, run: commands[id].run }
  }

  return {
    edit: computed((): ToolbarAction[] => [
      { icon: IconCopy, label: messages.value.copy, run: () => void store.mobileCopy() },
      { icon: IconPaste, label: messages.value.paste, run: () => void store.mobilePaste() },
      { icon: IconCut, label: messages.value.cut, run: () => void store.mobileCut() },
      command('selection.duplicate', IconDuplicate),
      command('selection.delete', IconDelete)
    ]),
    arrange: computed((): ToolbarAction[] => [
      command('selection.bringToFront', IconToFront, messages.value.front),
      command('selection.sendToBack', IconToBack, messages.value.back),
      command('selection.group', IconGroup),
      command('selection.ungroup', IconUngroup),
      command('selection.toggleLock', IconLock, messages.value.lock)
    ])
  }
}
