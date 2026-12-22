import type { Component } from 'vue'

import type { EditorCommandId } from '#vue/editor/commands/types'
import type { TestId } from '#vue/testing/test-id'

/** How the command palette lists an item, where that differs from the menu. */
interface PaletteDetails {
  icon?: Component
  label?: string
  description?: string
  keywords?: string[]
}

/** One item of a menu: a command, an action of the app's own, a toggle or a submenu. */
export interface MenuActionNode {
  separator?: false
  label: string
  /** The editor command it runs, when it is one. */
  id?: EditorCommandId
  /** Its id in the app's menu, for items that are not editor commands. */
  menuId?: string
  testId?: TestId
  action?: () => void
  disabled?: boolean

  icon?: Component
  shortcut?: string
  /** A shortcut only the command palette shows. */
  paletteShortcut?: string
  palette?: PaletteDetails

  /** Whether a toggle is on; items without it show no check mark. */
  checked?: boolean
  onCheckedChange?: (checked: boolean) => void
  /** The submenu it opens. */
  sub?: MenuEntry[]
}

/** The line between two groups of items. */
export interface MenuSeparatorNode {
  separator: true
}

export type MenuEntry = MenuActionNode | MenuSeparatorNode
