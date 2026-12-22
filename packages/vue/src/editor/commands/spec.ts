import type { Editor } from '@kalka/core/editor'

import type { useSelectionCapabilities } from '#vue/editor/selection-capabilities/use'
import type { commandMessageDefaults } from '#vue/i18n/messages/commands'

type Capabilities = ReturnType<typeof useSelectionCapabilities>

/** What a command acts on when it runs. */
export interface CommandTarget {
  editor: Editor
  /** The pages the selection can move to, in document order. */
  otherPages: () => readonly { id: string }[]
  moveSelectionToPage: (pageId: string) => void
  /** The opacity the number keys last asked for, and what merges its undo steps. */
  opacity: () => { value: number; coalesceKey?: string }
}

export type CommandLabel = keyof typeof commandMessageDefaults

/** One row of the command catalog: everything the editor knows about a command, in one place. */
export interface CommandSpec {
  label: CommandLabel | ((editor: Editor) => CommandLabel)
  /** The capability that enables it; a command without one always works. */
  needs?: Exclude<keyof Capabilities, 'selectedIds' | 'selectedNode'>
  run: (target: CommandTarget) => unknown
  /** The keys menus show, as portable tokens such as `MOD+D`. They also run the command. */
  shortcut?: string
  /** Every combination that runs it, when that is not just `shortcut`; empty when none does. */
  bindings?: readonly string[]
  /** The test id of its item in the canvas menu. */
  testId?: string
}

/** Checks a part of the catalog while it keeps its command ids as literal types. */
export function commandSpecs<Id extends string>(specs: Record<Id, CommandSpec>) {
  return specs
}

/** The ids of the selected layers, as a copy the editor may keep while the selection moves on. */
export function selectedIds(editor: Editor): string[] {
  return [...editor.state.selectedIds]
}
