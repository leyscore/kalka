import type { Component } from 'vue'

import type { EditorCommandMenuItem } from '#vue/editor/commands/types'
import type { TestId } from '#vue/testing/test-id'

export interface MenuSeparatorNode {
  separator: true
}

/** How the command palette shows a menu item, where it differs from the menu. */
interface MenuPaletteDisplay {
  label?: string
  description?: string
  icon?: Component
  keywords?: string[]
}

/** A menu item: a command, a check, or the way into the submenu it holds. */
export interface MenuActionNode extends EditorCommandMenuItem {
  separator?: false
  testId?: TestId
  /** Drawn before the label, where a menu shows icons. */
  icon?: Component
  sub?: MenuEntry[]
  /** The item's id in the app menu, for items that are no editor command. */
  menuId?: string
  palette?: MenuPaletteDisplay
  paletteShortcut?: string
}

export type MenuEntry = MenuActionNode | MenuSeparatorNode
