import type { ComputedRef } from 'vue'

import type { EditorCommandId } from '#vue/editor/commands/catalog'

export type { EditorCommandId }

/** A command bound to the current editor. */
export interface EditorCommand {
  id: EditorCommandId
  /** Its name in the current language; read it where it renders, so it follows the language. */
  readonly label: string
  enabled: ComputedRef<boolean>
  run: () => void
}

/** A command as a menu renders it: its label, its keys as this platform writes them, its state. */
export interface EditorCommandMenuItem {
  id: EditorCommandId
  label: string
  shortcut?: string
  readonly disabled: boolean
  action: () => void
}
