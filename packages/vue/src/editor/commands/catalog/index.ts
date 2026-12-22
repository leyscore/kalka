import { ARRANGE_COMMANDS } from '#vue/editor/commands/catalog/arrange'
import { COMPONENT_COMMANDS } from '#vue/editor/commands/catalog/components'
import { HISTORY_COMMANDS } from '#vue/editor/commands/catalog/history'
import { LAYER_COMMANDS } from '#vue/editor/commands/catalog/layers'
import { SELECT_COMMANDS } from '#vue/editor/commands/catalog/select'
import { SHAPE_COMMANDS } from '#vue/editor/commands/catalog/shapes'
import { VIEW_COMMANDS } from '#vue/editor/commands/catalog/view'

/** Every command of the editor, one entry each; its id is what menus and shortcuts name it by. */
export const COMMAND_CATALOG = {
  ...HISTORY_COMMANDS,
  ...SELECT_COMMANDS,
  ...LAYER_COMMANDS,
  ...ARRANGE_COMMANDS,
  ...SHAPE_COMMANDS,
  ...COMPONENT_COMMANDS,
  ...VIEW_COMMANDS
}

export type EditorCommandId = keyof typeof COMMAND_CATALOG
