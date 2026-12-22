import type { Component, ComputedRef } from 'vue'

import type { Editor } from '@kalka/core/editor'

import type { EditorCommandId } from '#vue/editor/commands/catalog'
import type { useSelectionCapabilities } from '#vue/editor/selection-capabilities/use'
import type { useSelectionState } from '#vue/editor/selection-state/use'
import type { commandMessages } from '#vue/i18n'

export type { EditorCommandId }

type SelectionCapabilities = ReturnType<typeof useSelectionCapabilities>
export type CommandMessages = ReturnType<typeof commandMessages.get>

/** The capabilities a command can wait for: those that answer yes or no. */
export type CommandCondition = {
  [Name in keyof SelectionCapabilities]: Name extends `can${string}` ? Name : never
}[keyof SelectionCapabilities]

/** An opacity to set; steps with the same `coalesceKey` undo together. */
export interface OpacityTarget {
  value: number
  coalesceKey?: string
}

/** What running a command may read, beyond the editor itself. */
export interface CommandContext {
  editor: Editor
  selection: ReturnType<typeof useSelectionState>
  opacityTarget: () => OpacityTarget
  /** Moves the selection to the first of the other pages. */
  moveToFirstOtherPage: () => void
}

/** How a command is reached from the keyboard and found by tests. */
export interface EditorCommandMetadata {
  /** The key menus show, in tokens such as `MOD+SHIFT+Z`. */
  shortcut?: string
  /** What the keyboard binds, in tinykeys syntax. */
  keybinding?: string | string[]
  contextTestId?: string
}

/** Everything one command is: its name, its keys, when it applies and what it does. */
export interface CommandDefinition extends EditorCommandMetadata {
  /** The message naming it; a function when the name follows the selection. */
  name: keyof CommandMessages | ((editor: Editor) => keyof CommandMessages)
  /** Always available when left out. */
  when?: CommandCondition
  run: (context: CommandContext) => unknown
}

export interface EditorCommand {
  id: EditorCommandId
  label: string
  enabled: ComputedRef<boolean>
  run: () => void
}

export type EditorCommands = Record<EditorCommandId, EditorCommand>

export interface EditorCommandMenuSeparator {
  separator: true
}

export interface EditorCommandMenuItem {
  label: string
  id?: EditorCommandId
  icon?: Component
  shortcut?: string
  disabled?: boolean
  action?: () => void
  checked?: boolean
  onCheckedChange?: (checked: boolean) => void
}

export type EditorCommandMenuEntry = EditorCommandMenuSeparator | EditorCommandMenuItem
