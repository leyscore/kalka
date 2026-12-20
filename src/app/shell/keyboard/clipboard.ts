import { useEventListener } from '@vueuse/core'

import { isSVGMarkup } from '@kalka/core/io'
import type { Vector } from '@kalka/scene-graph/primitives'
import { extractImageFilesFromClipboard, placeCanvasFiles } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { isHTMLSource } from '@/app/editor/clipboard/external-html'
import { isDesignClipboardHTML } from '@/app/editor/clipboard/html'
import { getInMemoryClipboardHTML } from '@/app/editor/clipboard/memory'
import { pasteClipboardHTML, pastePoint, pasteSVGText } from '@/app/editor/clipboard/paste'
import { selectionCenter } from '@/app/editor/clipboard/paste-over'
import { browserSystemClipboard } from '@/app/editor/clipboard/system/browser'
import { tauriSystemClipboard } from '@/app/editor/clipboard/system/tauri'
import type { SystemClipboard } from '@/app/editor/clipboard/system/types'
import { notificationMessages } from '@/app/i18n/notifications'
import { hasDocumentTextSelection, isEditing } from '@/app/shell/keyboard/focus'
import { shortcutCode } from '@/app/shell/keyboard/layout'
import { toast } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'

function cursorPosition(store: EditorStore) {
  const { cursorCanvasX: ccx, cursorCanvasY: ccy } = store.state
  return ccx != null && ccy != null ? { x: ccx, y: ccy } : undefined
}

export async function copyAndDeleteSelection(
  store: EditorStore,
  clipboard: SystemClipboard = browserSystemClipboard
): Promise<boolean> {
  try {
    const selectedIds = new Set(store.state.selectedIds)
    if (!(await clipboard.copy(store)) || !selectionMatches(store, selectedIds)) return false
    store.deleteSelected()
    return true
  } catch (error) {
    console.warn('Browser clipboard cut failed', error)
    return false
  }
}

function selectionMatches(store: EditorStore, selectedIds: Set<string>): boolean {
  return (
    selectedIds.size === store.state.selectedIds.size &&
    [...selectedIds].every((id) => store.state.selectedIds.has(id))
  )
}

export function bindEditorClipboard(store: EditorStore) {
  /** Figma's Paste over selection: what the clipboard holds, centred on the selection. */
  function pasteOver(e: ClipboardEvent, center: Vector) {
    const imageFiles = extractImageFilesFromClipboard(e)
    if (imageFiles.length) {
      void placeCanvasFiles(store, imageFiles, center.x, center.y)
      return
    }
    const html = e.clipboardData?.getData('text/html') ?? ''
    const text = e.clipboardData?.getData('text/plain') ?? ''
    if (!html && isSVGMarkup(text)) {
      void pasteSVGText(store, text, center)
      return
    }
    const source = html || (isHTMLSource(text) ? text : getInMemoryClipboardHTML())
    if (source) void pasteClipboardHTML(store, source, center)
    else toast.info(notificationMessages.get().nothingToPaste)
  }

  useEventListener(window, 'copy', (e: ClipboardEvent) => {
    if (isEditing(e) || hasDocumentTextSelection()) return
    e.preventDefault()
    if (isTauri()) {
      void tauriSystemClipboard.copy(store)
      return
    }
    void browserSystemClipboard.copy(store)
  })

  // A document open to view only copies, as Figma's viewers do, but neither cuts nor pastes.
  useEventListener(window, 'cut', (e: ClipboardEvent) => {
    if (isEditing(e) || store.state.viewOnly) return
    e.preventDefault()
    if (isTauri()) {
      const selectedIds = new Set(store.state.selectedIds)
      void tauriSystemClipboard.copy(store).then((copied) => {
        if (copied && selectionMatches(store, selectedIds)) store.deleteSelected()
        return undefined
      })
      return
    }
    void copyAndDeleteSelection(store)
  })

  // Cmd+Shift+V still pastes through the browser; the key says to paste over the selection.
  let overSelection = false
  useEventListener(
    window,
    'keydown',
    (e: KeyboardEvent) => {
      overSelection =
        shortcutCode(e) === 'KeyV' && e.shiftKey && (e.metaKey || e.ctrlKey) && !e.altKey
    },
    { capture: true }
  )

  useEventListener(window, 'paste', (e: ClipboardEvent) => {
    if (isEditing(e) || store.state.viewOnly) return
    e.preventDefault()

    const over = overSelection ? selectionCenter(store) : undefined
    overSelection = false
    if (over) {
      pasteOver(e, over)
      return
    }

    const cursorPos = cursorPosition(store)

    const imageFiles = extractImageFilesFromClipboard(e)
    if (imageFiles.length) {
      const { x, y } = pastePoint(store, cursorPos)
      void placeCanvasFiles(store, imageFiles, x, y)
      return
    }

    // Like Figma, Paste keeps the copied position; Paste here in the canvas menu uses the cursor.
    const html = e.clipboardData?.getData('text/html') ?? ''
    if (html && isDesignClipboardHTML(html)) {
      void pasteClipboardHTML(store, html)
      return
    }

    const text = e.clipboardData?.getData('text/plain') ?? ''
    if (isSVGMarkup(text)) {
      void pasteSVGText(store, text, cursorPos)
      return
    }

    if (html) {
      void pasteClipboardHTML(store, html)
      return
    }

    // HTML source copied as text, such as a component from a code editor, pastes as layers.
    if (isHTMLSource(text)) {
      void pasteClipboardHTML(store, text)
      return
    }

    if (isTauri()) {
      void tauriSystemClipboard.paste(store, undefined)
      return
    }

    const memoryHTML = getInMemoryClipboardHTML()
    if (memoryHTML) {
      void pasteClipboardHTML(store, memoryHTML)
      return
    }
    // A paste that finds nothing says so rather than doing nothing.
    toast.info(notificationMessages.get().nothingToPaste)
  })
}
