import { mapValues } from 'es-toolkit/object'
import { computed } from 'vue'

import { COMMAND_CATALOG, type EditorCommandId } from '#vue/editor/commands/catalog'
import { editorCommandMetadata } from '#vue/editor/commands/registry'
import { formatShortcut } from '#vue/editor/commands/shortcut'
import type { CommandLabel, CommandSpec, CommandTarget } from '#vue/editor/commands/spec'
import type { EditorCommand, EditorCommandMenuItem } from '#vue/editor/commands/types'
import type { useSelectionCapabilities } from '#vue/editor/selection-capabilities/use'

interface CommandBinding {
  target: CommandTarget
  capabilities: ReturnType<typeof useSelectionCapabilities>
  /** The command labels in the current language. */
  messages: { readonly value: Record<CommandLabel, string> }
}

const ALWAYS = computed(() => true)

/** Binds every command of the catalog to one editor. */
export function bindCommands({
  target,
  capabilities,
  messages
}: CommandBinding): Record<EditorCommandId, EditorCommand> {
  return mapValues(COMMAND_CATALOG, ({ label, needs, run }: CommandSpec, id) => ({
    id,
    get label() {
      return messages.value[typeof label === 'string' ? label : label(target.editor)]
    },
    enabled: needs ? capabilities[needs] : ALWAYS,
    run: () => void run(target)
  }))
}

/** Looking commands up, running them when they are enabled, and showing them in menus. */
export function commandActions(commands: Record<EditorCommandId, EditorCommand>) {
  const getCommand = (id: EditorCommandId): EditorCommand => commands[id]

  const runCommand = (id: EditorCommandId): void => {
    const { enabled, run } = getCommand(id)
    if (enabled.value) run()
  }

  const menuItem = (
    id: EditorCommandId,
    shortcut = editorCommandMetadata(id).shortcut
  ): EditorCommandMenuItem => {
    const { label, enabled } = getCommand(id)
    return {
      id,
      label,
      shortcut: formatShortcut(shortcut),
      // Read when the menu shows the item, so a selection change does not rebuild whole menus.
      get disabled() {
        return !enabled.value
      },
      action: () => runCommand(id)
    }
  }

  return { getCommand, runCommand, menuItem }
}
