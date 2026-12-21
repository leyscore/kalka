import { useStore } from '@nanostores/vue'
import { mapValues } from 'es-toolkit/object'
import { computed } from 'vue'

import { COMMAND_CATALOG } from '#vue/editor/commands/catalog'
import { editorCommandMetadata } from '#vue/editor/commands/metadata'
import { formatShortcut } from '#vue/editor/commands/shortcut'
import type {
  CommandContext,
  CommandDefinition,
  EditorCommand,
  EditorCommandId,
  EditorCommandMenuItem,
  EditorCommands,
  OpacityTarget
} from '#vue/editor/commands/types'
import { useEditor } from '#vue/editor/context'
import { useSelectionCapabilities } from '#vue/editor/selection-capabilities/use'
import { useSelectionState } from '#vue/editor/selection-state/use'
import { commandMessages } from '#vue/i18n'
import { usePageList } from '#vue/primitives/PageList/usePageList'

export type {
  EditorCommand,
  EditorCommandId,
  EditorCommandMenuEntry,
  EditorCommandMenuItem,
  EditorCommandMenuSeparator
} from '#vue/editor/commands/types'

/**
 * The editor's commands, bound to the current editor: each knows its translated name, whether it
 * applies to the selection and how to run. Menus, toolbars and shortcuts name commands rather
 * than call the editor, so all of them agree on what is available.
 */
export function useEditorCommands() {
  const editor = useEditor()
  const selection = useSelectionState()
  const capabilities = useSelectionCapabilities()
  const messages = useStore(commandMessages)
  const { pages } = usePageList()
  const otherPages = computed(() =>
    pages.value.filter(({ id }) => id !== editor.state.currentPageId)
  )
  let opacityTarget: OpacityTarget = { value: 1 }

  function moveSelectionToPage(pageId: string) {
    if (capabilities.canMoveToPage.value) editor.moveToPage(pageId)
  }

  const context: CommandContext = {
    editor,
    selection,
    opacityTarget: () => opacityTarget,
    moveToFirstOtherPage: () => moveSelectionToPage(otherPages.value[0].id)
  }
  const always = computed(() => true)

  function bind({ name, when, run }: CommandDefinition, id: EditorCommandId): EditorCommand {
    return {
      id,
      // Read when shown: a command's name follows the language, and sometimes the selection.
      get label() {
        return messages.value[typeof name === 'function' ? name(editor) : name]
      },
      enabled: when ? capabilities[when] : always,
      run: () => void run(context)
    }
  }
  const commands: EditorCommands = mapValues(COMMAND_CATALOG, bind)

  /** Runs a command if it applies; a shortcut pressed when it does not does nothing. */
  function runCommand(id: EditorCommandId) {
    if (commands[id].enabled.value) commands[id].run()
  }

  /** A command as a menu shows it, under its own shortcut unless given another. */
  function menuItem(
    id: EditorCommandId,
    shortcut = editorCommandMetadata(id).shortcut
  ): EditorCommandMenuItem {
    const { label, enabled } = commands[id]
    return {
      id,
      label,
      shortcut: formatShortcut(shortcut),
      get disabled() {
        return !enabled.value
      },
      action: () => runCommand(id)
    }
  }

  return {
    commands,
    getCommand: (id: EditorCommandId) => commands[id],
    runCommand,
    menuItem,
    otherPages,
    moveSelectionToPage,
    /** The opacity the next `selection.setOpacity` sets. */
    setOpacityTarget: (value: number, coalesceKey?: string) => {
      opacityTarget = { value, coalesceKey }
    }
  }
}
