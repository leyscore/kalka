import { computed, type Component } from 'vue'

import {
  editorCommandMetadata,
  formatShortcut,
  useEditorCommands,
  type EditorCommandId
} from '@kalka/vue'

import type { MenuAction } from '@/components/menu-rows/rows'

/** Rows for an `ActionMenu` that run editor commands, by row id, and follow what each allows. */
export function useCommandActions<Id extends string>(
  commands: Record<Id, EditorCommandId>,
  icons: Partial<Record<Id, Component>> = {}
) {
  const { getCommand, runCommand } = useEditorCommands()
  return computed(() =>
    (Object.keys(commands) as Id[]).map((id): MenuAction => {
      const command = commands[id]
      const { enabled, label } = getCommand(command)
      return {
        id,
        label,
        icon: icons[id],
        shortcut: formatShortcut(editorCommandMetadata(command).shortcut),
        disabled: !enabled.value,
        run: () => runCommand(command)
      }
    })
  )
}
