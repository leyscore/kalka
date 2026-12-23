import { useEventListener } from '@vueuse/core'

import { isSVGMarkup } from '@kalka/core/io'
import type { Vector } from '@kalka/scene-graph/primitives'
import { extractImageFilesFromClipboard, placeCanvasFiles } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { cutOnceCopied } from '@/app/editor/clipboard/cut'
import { isHTMLSource } from '@/app/editor/clipboard/external-html'
import { isDesignClipboardHTML } from '@/app/editor/clipboard/html'
import { lastCopiedHTML } from '@/app/editor/clipboard/last-copy'
import { pasteClipboardHTML, pastePoint, pasteSVGText } from '@/app/editor/clipboard/paste'
import { selectionCenter } from '@/app/editor/clipboard/paste-on-selection'
import { systemClipboard, type SystemClipboard } from '@/app/editor/clipboard/system'
import { notificationMessages } from '@/app/i18n/notifications'
import { hasDocumentTextSelection, isEditing } from '@/app/shell/keyboard/focus'
import { shortcutCode } from '@/app/shell/keyboard/layout'
import { toast } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'

/** Cuts the selection, and returns whether it went. */
export async function copyAndDeleteSelection(
  store: EditorStore,
  clipboard: SystemClipboard = systemClipboard()
): Promise<boolean> {
  try {
    return await cutOnceCopied(store, () => clipboard.copy(store))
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

/** Elements a piece of a page has and plain words never do. */
const PAGE_PARTS =
  /<(?:img|picture|svg|video|button|input|form|nav|main|section|header|footer|figure)[\s/>]/i

/**
 * HTML to paste as layers when the clipboard has no HTML of its own: source copied as text, such
 * as a component from a code editor, or what was last copied in Kalka.
 */
function otherHTML({ text }: Pasted): string | null {
  return isHTMLSource(text) ? text : lastCopiedHTML()
}

/**
 * Whether a paste is for the canvas even while an empty field has the keyboard: layers, a picture,
 * or a piece of a page. Words stay in the field, also when the app they come from wraps them in
 * HTML, as mail and note apps do.
 */
export function isCanvasPaste(event: ClipboardEvent): boolean {
  const { images, html, text } = readPaste(event)
  if (images.length > 0 || isDesignClipboardHTML(html)) return true
  return isSVGMarkup(text) || isHTMLSource(text) || PAGE_PARTS.test(html)
}

/** Pastes on the canvas what a paste brings, wherever the keyboard was. */
export function pasteOnCanvas(store: EditorStore, event: ClipboardEvent): void {
  event.preventDefault()
  event.stopPropagation()
  paste(store, readPaste(event))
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
  if (source) void pasteClipboardHTML(store, source, { at: center })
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
    void systemClipboard().paste(store, undefined)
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
    void copyAndDeleteSelection(store)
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
