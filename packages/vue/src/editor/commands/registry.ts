import { mapValues } from 'es-toolkit/object'

import { COMMAND_CATALOG, type EditorCommandId } from '#vue/editor/commands/catalog'
import { shortcutBinding } from '#vue/editor/commands/shortcut'
import type { CommandSpec } from '#vue/editor/commands/spec'

/** What menus, tooltips and keyboard handlers need of a command without running it. */
export interface EditorCommandMetadata {
  /** The keys to show, as portable tokens; pass them through `formatShortcut`. */
  shortcut?: string
  /** The keys to listen for, as tinykeys bindings. */
  keybinding?: string | string[]
  /** The test id of its item in the canvas menu. */
  contextTestId?: string
}

function keybinding({ shortcut, bindings }: CommandSpec): string | string[] | undefined {
  if (!bindings) return shortcut && shortcutBinding(shortcut)
  return bindings.length > 0 ? bindings.map(shortcutBinding) : undefined
}

export const EDITOR_COMMAND_METADATA: Record<EditorCommandId, EditorCommandMetadata> = mapValues(
  COMMAND_CATALOG,
  (spec: CommandSpec) => ({
    shortcut: spec.shortcut,
    keybinding: keybinding(spec),
    contextTestId: spec.testId
  })
)

export function editorCommandMetadata(id: EditorCommandId): EditorCommandMetadata {
  return EDITOR_COMMAND_METADATA[id]
}
