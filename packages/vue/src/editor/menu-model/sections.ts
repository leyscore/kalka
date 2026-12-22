import type { EditorCommandId } from '#vue/editor/commands/types'
import type { MenuActionNode, MenuEntry } from '#vue/editor/menu-model/types'

/** Looks up a command as a menu shows it, as `useEditorCommands().menuItem` does. */
export type CommandMenuItem = (id: EditorCommandId) => MenuActionNode

/** Joins sections into one menu, with a separator between those that have items. */
export function menuSections(sections: readonly MenuActionNode[][]): MenuEntry[] {
  return sections
    .filter((items) => items.length > 0)
    .flatMap((items, index): MenuEntry[] => (index > 0 ? [{ separator: true }, ...items] : items))
}

/** Turns command ids into menu items. */
export function commandItems(menuItem: CommandMenuItem) {
  return (...ids: EditorCommandId[]): MenuActionNode[] => ids.map((id) => menuItem(id))
}
