import { mapValues, pick } from 'es-toolkit/object'

import { COMMAND_CATALOG, type EditorCommandId } from '#vue/editor/commands/catalog'
import type { CommandDefinition, EditorCommandMetadata } from '#vue/editor/commands/types'

const definitions: Record<EditorCommandId, CommandDefinition> = COMMAND_CATALOG

/** Each command's keys and test id, for code that lists commands without an editor. */
export const EDITOR_COMMAND_METADATA: Record<EditorCommandId, EditorCommandMetadata> = mapValues(
  definitions,
  (definition) => pick(definition, ['shortcut', 'keybinding', 'contextTestId'])
)

export function editorCommandMetadata(id: EditorCommandId): EditorCommandMetadata {
  return EDITOR_COMMAND_METADATA[id]
}
