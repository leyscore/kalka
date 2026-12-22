import { useStore } from '@nanostores/vue'
import { computed } from 'vue'

import { bindCommands, commandActions } from '#vue/editor/commands/actions'
import type { CommandTarget } from '#vue/editor/commands/spec'
import { useSelectionCapabilities } from '#vue/editor/selection-capabilities/use'
import { commandMessages } from '#vue/i18n'
import { usePageList } from '#vue/primitives/PageList/usePageList'

export type { EditorCommand, EditorCommandId } from '#vue/editor/commands/types'

/**
 * The editor's commands, for menus, toolbars and keyboard handlers: what each is called, whether
 * the selection allows it, and how to run it.
 */
export function useEditorCommands() {
  const { editor, pages, currentPageId } = usePageList()
  const capabilities = useSelectionCapabilities()
  const messages = useStore(commandMessages)

  const otherPages = computed(() => pages.value.filter(({ id }) => id !== currentPageId.value))

  function moveSelectionToPage(pageId: string): void {
    if (capabilities.canMoveToPage.value) editor.moveToPage(pageId)
  }

  let opacity: ReturnType<CommandTarget['opacity']> = { value: 1 }
  /** Sets what the opacity command applies next; steps that share a key undo together. */
  function setOpacityTarget(value: number, coalesceKey?: string): void {
    opacity = { value, coalesceKey }
  }

  const commands = bindCommands({
    target: {
      editor,
      otherPages: () => otherPages.value,
      moveSelectionToPage,
      opacity: () => opacity
    },
    capabilities,
    messages
  })

  return {
    commands,
    otherPages,
    moveSelectionToPage,
    setOpacityTarget,
    ...commandActions(commands)
  }
}
