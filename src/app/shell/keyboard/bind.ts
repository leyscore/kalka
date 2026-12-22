import type { KeyBindingMap } from 'tinykeys'
import { onScopeDispose } from 'vue'

import { TOOL_SHORTCUTS } from '@kalka/core/editor'

import { stopCommentPlacing } from '@/app/comments/service'
import type { EditorStore } from '@/app/editor/active-store'
import type { ShortcutContext, ShortcutDefinition } from '@/app/shell/keyboard/definition'
import {
  hasOpenLayer,
  isButtonActivation,
  isEditing,
  isInOverlay
} from '@/app/shell/keyboard/focus'
import { markShortcutUsed } from '@/app/shell/keyboard/help'
import { layoutKeys } from '@/app/shell/keyboard/layout'
import { editorShortcutDefinitions } from '@/app/shell/keyboard/registry'
import { useSpaceHand } from '@/app/shell/keyboard/space-tool'

/** The tools' own keys, which a document open to view only keeps: there they select or pan. */
function toolShortcuts(onPick: () => void): ShortcutDefinition[] {
  return Object.entries(TOOL_SHORTCUTS).flatMap(([keys, tool]) => {
    if (!tool) return []
    return {
      id: `tool:${keys}`,
      keys,
      run: ({ store }) => {
        onPick()
        stopCommentPlacing(store)
        store.setTool(tool)
      },
      viewing: true
    }
  })
}

/** Whether what the canvas is doing leaves a shortcut its key. */
function worksNow({ state }: EditorStore, shortcut: ShortcutDefinition): boolean {
  if (state.play && !shortcut.preview) return false
  return !state.viewOnly || Boolean(shortcut.viewing)
}

/**
 * Whether a shortcut undoes or redoes. Outside a field, the browser would answer these keys by
 * taking back what was typed last in one, even a field already left, and so edit the document.
 */
function isHistoryKey({ id }: ShortcutDefinition): boolean {
  return id === 'edit.undo' || id === 'edit.redo'
}

/** Whether a key belongs to what is in front of the canvas or in focus: a menu, a field, a button. */
function isTaken(
  event: KeyboardEvent,
  { state }: EditorStore,
  { whileEditingText }: ShortcutDefinition,
  isTyping: () => boolean
): boolean {
  if (hasOpenLayer()) return true
  // Text being edited on the canvas keeps its keys, except the document's own shortcuts.
  if (state.editingTextId) return !whileEditingText
  return (
    // The variables cover the canvas, so its keys must not reach layers that cannot be seen.
    state.variablesOpen ||
    state.numberFieldFocused ||
    isTyping() ||
    isEditing(event) ||
    isInOverlay(event) ||
    isButtonActivation(event)
  )
}

/** Binds the editor's keys to the window, for as long as the calling scope lives. */
export function bindShortcuts(context: ShortcutContext, isTyping: () => boolean): void {
  const { store } = context
  const forgetHeldTool = useSpaceHand(store, () => isTyping() || !!store.state.editingTextId)

  function press(shortcut: ShortcutDefinition, event: KeyboardEvent) {
    shortcut.run(context, event)
    markShortcutUsed(shortcut.id)
    if (shortcut.takesKey?.(event) ?? true) event.preventDefault()
  }

  const everywhere: KeyBindingMap = {}
  const onCanvas: KeyBindingMap = {}
  for (const shortcut of [...toolShortcuts(forgetHeldTool), ...editorShortcutDefinitions()]) {
    for (const keys of [shortcut.keys].flat()) {
      if (shortcut.global) {
        everywhere[keys] = (event) => press(shortcut, event)
        continue
      }
      onCanvas[keys] = (event) => {
        if (isTaken(event, store, shortcut, isTyping) || !worksNow(store, shortcut)) {
          if (isHistoryKey(shortcut) && !isEditing(event)) event.preventDefault()
          return
        }
        press(shortcut, event)
      }
    }
  }

  const stops = [onCanvas, everywhere].map((keys) => layoutKeys(window, keys, { capture: true }))
  onScopeDispose(() => {
    for (const stop of stops) stop()
  })
}
