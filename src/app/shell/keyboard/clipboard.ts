import { useEventListener } from '@vueuse/core'
import { isEqual } from 'es-toolkit'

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

/** The computer's clipboard, which the desktop app reaches in its own way. */
function systemClipboard(): SystemClipboard {
  return isTauri() ? tauriSystemClipboard : browserSystemClipboard
}

/**
 * Cuts the selection, and returns whether it went. The clipboard answers later, so the layers are
 * deleted only once they are safe there, and only while they are still what is selected.
 */
export async function copyAndDeleteSelection(
  store: EditorStore,
  clipboard: SystemClipboard = browserSystemClipboard
): Promise<boolean> {
  const cut = new Set(store.state.selectedIds)
  try {
    const copied = await clipboard.copy(store)
    if (!copied || !isEqual(cut, new Set(store.state.selectedIds))) return false
    store.deleteSelected()
    return true
  } catch (error) {
    console.warn('Could not cut the selection', error)
    return false
  }
}

/** What a paste brings, read at once: the event's data is gone once its handler returns. */
function readPaste(event: ClipboardEvent) {
  const read = (type: string) => event.clipboardData?.getData(type) ?? ''
  return {
    images: extractImageFilesFromClipboard(event),
    html: read('text/html'),
    text: read('text/plain')
  }
}
type Pasted = ReturnType<typeof readPaste>

/**
 * HTML to paste as layers when the clipboard has no HTML of its own: source copied as text, such
 * as a component from a code editor, or what was last copied in Kalka.
 */
function otherHTML({ text }: Pasted): string | null {
  return isHTMLSource(text) ? text : getInMemoryClipboardHTML()
}

function saysNothingToPaste() {
  toast.info(notificationMessages.get().nothingToPaste)
}

/** Figma's Paste over selection: what the clipboard holds, centred on the selection. */
function pasteOver(store: EditorStore, pasted: Pasted, center: Vector) {
  const { images, html, text } = pasted
  if (images.length > 0) {
    void placeCanvasFiles(store, images, center.x, center.y)
    return
  }
  if (!html && isSVGMarkup(text)) {
    void pasteSVGText(store, text, center)
    return
  }
  const source = html || otherHTML(pasted)
  if (source) void pasteClipboardHTML(store, source, center)
  else saysNothingToPaste()
}

/**
 * Paste. Images and SVG land at the pointer; layers and HTML keep the position they were copied
 * from, as in Figma, whose Paste here in the canvas menu uses the pointer instead.
 */
function paste(store: EditorStore, pasted: Pasted) {
  const { images, html, text } = pasted
  const { cursorCanvasX: x, cursorCanvasY: y } = store.state
  const pointer = x === null || y === null ? undefined : { x, y }

  if (images.length > 0) {
    const at = pastePoint(store, pointer)
    void placeCanvasFiles(store, images, at.x, at.y)
    return
  }
  // Layers copied in a design app come with a plain text of them, which must not win.
  const isDesign = html !== '' && isDesignClipboardHTML(html)
  if (!isDesign && isSVGMarkup(text)) {
    void pasteSVGText(store, text, pointer)
    return
  }
  if (!html && !isHTMLSource(text) && isTauri()) {
    void tauriSystemClipboard.paste(store, undefined)
    return
  }
  const source = html || otherHTML(pasted)
  if (source) void pasteClipboardHTML(store, source)
  else saysNothingToPaste()
}

/** Copy, cut and paste on the canvas, from the keyboard or the browser's own menu. */
export function bindEditorClipboard(store: EditorStore): void {
  useEventListener(window, 'copy', (event: ClipboardEvent) => {
    if (isEditing(event) || hasDocumentTextSelection()) return
    event.preventDefault()
    void systemClipboard().copy(store)
  })

  // A document open to view only copies, as Figma's viewers do, but neither cuts nor pastes.
  const mayEdit = (event: ClipboardEvent) => !isEditing(event) && !store.state.viewOnly

  useEventListener(window, 'cut', (event: ClipboardEvent) => {
    if (!mayEdit(event)) return
    event.preventDefault()
    void copyAndDeleteSelection(store, systemClipboard())
  })

  // ⇧⌘V pastes through the browser as ⌘V does, so only the key says to paste over the selection.
  let overSelection = false
  useEventListener(
    window,
    'keydown',
    (event: KeyboardEvent) => {
      const { shiftKey, altKey, metaKey, ctrlKey } = event
      overSelection = shiftKey && !altKey && (metaKey || ctrlKey) && shortcutCode(event) === 'KeyV'
    },
    { capture: true }
  )

  useEventListener(window, 'paste', (event: ClipboardEvent) => {
    if (!mayEdit(event)) return
    event.preventDefault()
    const center = overSelection ? selectionCenter(store) : undefined
    overSelection = false
    if (center) pasteOver(store, readPaste(event), center)
    else paste(store, readPaste(event))
  })
}
