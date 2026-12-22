import { arrangeCommands } from '#vue/editor/commands/catalog/arrange'
import { componentCommands } from '#vue/editor/commands/catalog/components'
import { historyCommands } from '#vue/editor/commands/catalog/history'
import { layerCommands } from '#vue/editor/commands/catalog/layers'
import { selectCommands } from '#vue/editor/commands/catalog/select'
import { shapeCommands } from '#vue/editor/commands/catalog/shapes'
import { viewCommands } from '#vue/editor/commands/catalog/view'

/**
 * Every command of the editor. Adding one is adding a row: its id, its metadata, its place in
 * `useEditorCommands()` and its shortcut all come from here.
 */
export const COMMAND_CATALOG = {
  ...historyCommands,
  ...selectCommands,
  ...layerCommands,
  ...componentCommands,
  ...arrangeCommands,
  ...shapeCommands,
  ...viewCommands
}

export type EditorCommandId = keyof typeof COMMAND_CATALOG

export const EDITOR_COMMAND_IDS = Object.keys(COMMAND_CATALOG) as EditorCommandId[]
