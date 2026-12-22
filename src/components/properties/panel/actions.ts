import { computed, type Component } from 'vue'

import {
  editorCommandMetadata,
  formatShortcut,
  useEditorCommands,
  type EditorCommandId
} from '@kalka/vue'

/** One row of an `ActionMenu`: what it says and what choosing it does. */
export interface MenuAction {
  /** Unique in the menu; tests find the row by it. */
  id: string
  label: string
  icon?: Component
  shortcut?: string
  disabled?: boolean
  /** The choice in force, marked at the end of its row. */
  checked?: boolean
  run: () => void
}

/** Rows that belong together; a line separates each group from the one before it. */
export interface MenuActionGroup {
  heading?: string
  actions: readonly MenuAction[]
}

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
