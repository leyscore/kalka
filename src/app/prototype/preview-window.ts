// A prototype presented in a window of its own, as Figma's presentation opens in a new tab: it
// can sit on a second screen while the design stays open in the editor. The window is an empty
// page of the editor's own origin that the editor draws into (`PreviewWindow.vue` teleports the
// presenter there), so the presentation reads the open document and follows every edit live.

import { shallowRef } from 'vue'

import { presentationStart } from '@kalka/core/editor'
import { editorMessages } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'

/** The window's name: opening it again brings the same window back rather than another. */
export const PREVIEW_WINDOW_NAME = 'kalka-preview'

/** How large the window first opens, in CSS pixels, at most the screen's own size. */
const PREVIEW_WINDOW_SIZE = { width: 1280, height: 860 }

export interface PreviewWindow {
  /** Which opening this is: each opening draws a presenter of its own. */
  id: number
  /** The document presented, with the page and the screen it started from. */
  store: EditorStore
  pageId: string
  startId: string
  /** Changing it restarts the presentation. */
  revision: number
  view: Window
  /** Where the presenter is drawn in that window. */
  mount: HTMLElement
}

/** The open preview window, if any; one at a time, as Figma keeps one presentation tab. */
export const previewWindow = shallowRef<PreviewWindow | null>(null)

let stopSync: (() => void) | null = null
let openings = 0

/** The editor's styles and the attributes its theme sets, copied into the window. */
function copyStyles(view: Window): () => void {
  const target = view.document
  const copy = (node: Node) => {
    if (
      node instanceof HTMLStyleElement ||
      (node instanceof HTMLLinkElement && node.rel === 'stylesheet')
    )
      target.head.append(target.importNode(node, true))
  }
  for (const node of document.head.childNodes) copy(node)
  const root = document.documentElement
  const copyRoot = () => {
    for (const { name, value } of root.attributes) target.documentElement.setAttribute(name, value)
  }
  copyRoot()
  // Styles that load later, such as a lazily loaded panel's, and a change of theme follow.
  const heads = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) copy(node)
  })
  heads.observe(document.head, { childList: true })
  const theme = new MutationObserver(copyRoot)
  theme.observe(root, { attributes: true })
  return () => {
    heads.disconnect()
    theme.disconnect()
  }
}

/**
 * The editor's fonts, which the page added by script and so belong to its document alone: the
 * window gets the same font faces, now and as more load.
 */
function copyFonts(view: Window): () => void {
  const copy = () => {
    for (const face of document.fonts) {
      if (face.status !== 'loaded' || view.document.fonts.has(face)) continue
      try {
        view.document.fonts.add(face)
        // oxlint-disable-next-line kalka/no-silent-catch -- A face from a stylesheet belongs to it; the stylesheet copied over brings it too.
      } catch {}
    }
  }
  copy()
  document.fonts.addEventListener('loadingdone', copy)
  return () => document.fonts.removeEventListener('loadingdone', copy)
}

function prepareWindow(view: Window, title: string): HTMLElement {
  const target = view.document
  target.title = title
  target.body.replaceChildren()
  target.body.style.cssText = 'margin:0;overflow:hidden'
  for (const node of target.head.querySelectorAll('style, link[rel="stylesheet"]')) node.remove()
  const mount = target.createElement('div')
  mount.style.cssText = 'position:fixed;inset:0'
  target.body.append(mount)
  return mount
}

/** Where a presentation of the document's current page starts, or null for a page with no frame. */
function startOf(store: EditorStore): { pageId: string; startId: string } | null {
  const pageId = store.state.currentPageId
  const startId =
    store.state.play?.present?.startId ??
    presentationStart(store.graph, pageId, store.state.selectedIds)
  return startId ? { pageId, startId } : null
}

export function closePreviewWindow(): void {
  const open = previewWindow.value
  stopSync?.()
  stopSync = null
  previewWindow.value = null
  if (open && !open.view.closed) open.view.close()
}

/**
 * Presents the document's current page in a window of its own, from the screen the editor
 * previews or the selected one. A preview running in the editor moves to the window. Returns
 * false when there is nothing to present or the browser blocked the window.
 */
export function openPreviewWindow(store: EditorStore, title: string): boolean {
  const start = startOf(store)
  if (!start) return false
  const width = Math.min(PREVIEW_WINDOW_SIZE.width, window.screen.availWidth)
  const height = Math.min(PREVIEW_WINDOW_SIZE.height, window.screen.availHeight)
  const view = window.open('', PREVIEW_WINDOW_NAME, `popup,width=${width},height=${height}`)
  if (!view) return false

  stopSync?.()
  const mount = prepareWindow(view, title)
  const stopStyles = copyStyles(view)
  const stopFonts = copyFonts(view)
  // Closing the window ends the presentation; closing the editor closes the window.
  const onClosed = () => {
    if (previewWindow.value?.view === view) closePreviewWindow()
  }
  view.addEventListener('pagehide', onClosed)
  window.addEventListener('pagehide', closePreviewWindow)
  stopSync = () => {
    stopStyles()
    stopFonts()
    view.removeEventListener('pagehide', onClosed)
    window.removeEventListener('pagehide', closePreviewWindow)
  }

  if (store.state.play) store.stopPlay()
  previewWindow.value = { id: ++openings, store, ...start, revision: 0, view, mount }
  view.focus()
  return true
}

/** Plays the presentation in the window again from its first screen. */
export function restartPreviewWindow(): void {
  const open = previewWindow.value
  if (open) previewWindow.value = { ...open, revision: open.revision + 1 }
}

/**
 * Presents the document in a window of its own, for the editor's commands: a page with no frame
 * presents nothing, and a blocked window says how to allow it.
 */
export function presentInWindow(store: EditorStore): void {
  const messages = editorMessages.get()
  const title = messages.previewWindowTitle({ name: store.state.documentName })
  if (openPreviewWindow(store, title)) return
  if (startOf(store)) toast.error(messages.previewWindowBlocked)
}
