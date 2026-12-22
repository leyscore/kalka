import type { Component } from 'vue'

/** One row of a menu: what it says, and what choosing it does or which rows it opens. */
export interface MenuAction {
  /** Unique in the menu; tests find the row by it. */
  id: string
  label: string
  icon?: Component
  shortcut?: string
  disabled?: boolean
  /** The choice in force, marked at the end of its row. */
  checked?: boolean
  /** Deletes something: drawn in the color of errors. */
  danger?: boolean
  /** Leaves the app, which an arrow at the end of the row says. */
  external?: boolean
  run?: () => void
  /** Rows of a menu of their own, beside this one. */
  sub?: readonly MenuActionGroup[]
}

/** Rows that belong together; a line separates each group from the one before it. */
export interface MenuActionGroup {
  heading?: string
  actions: readonly MenuAction[]
}
