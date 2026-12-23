import type { Editor } from '@kalka/core/editor'
import { isSVGMarkup } from '@kalka/core/io'
import type { Vector } from '@kalka/scene-graph/primitives'

import { addSnapshotBreakpoints, splitSnapshotBreakpoints } from './breakpoints'
import {
  externalHTMLAsDesignClipboard,
  isExternalHTML,
  isWholePage,
  pasteInPageCode
} from './external-html'
import { registerPastedFonts } from './fonts'
import { snapshotOf } from './last-copy'
import { splitInPageCopy } from './page-copy'

type PasteOptions = NonNullable<Parameters<Editor['pasteFromHTML']>[2]>

/** Pastes markup, `at` a point when there is one: copied layers, or a page from anywhere else. */
export async function pasteClipboardHTML(
  editor: Editor,
  html: string,
  { at: pointer, ...options }: PasteOptions & { at?: Vector } = {}
): Promise<void> {
  const snapshot = snapshotOf(html)
  if (snapshot) {
    await editor.pasteSnapshot(snapshot, pointer, options)
    return
  }
  // Markup from a web page or a code editor becomes editable layers.
  if (!isExternalHTML(html)) {
    await editor.pasteFromHTML(html, pointer, options)
    return
  }
  // A page copied at several widths pastes as an artboard with a breakpoint for each.
  const { html: written, inPage } = splitInPageCopy(html)
  const { html: widest, breakpoints } = splitSnapshotBreakpoints(written)
  const isPlaced = pointer !== undefined || options.replaceSelection
  if (!isPlaced && breakpoints.length === 0 && (await pasteInPageCode(editor, inPage ?? widest)))
    return
  // A page goes beside the others, not in the one the last paste selected.
  if (isWholePage(widest) && !options.replaceSelection) editor.clearSelection()
  // The page's own fonts, when the copy carries them, draw its text on the canvas.
  registerPastedFonts(widest)
  const design = await externalHTMLAsDesignClipboard(editor.graph, widest)
  await editor.pasteFromHTML(design ?? widest, pointer, options)
  const pasted = [...editor.state.selectedIds]
  const [primaryId] = pasted
  if (design && breakpoints.length > 0 && pasted.length === 1 && primaryId) {
    await addSnapshotBreakpoints(editor, primaryId, breakpoints)
  }
}

/** Where to paste what says no place of its own: at the pointer, or else amid what is on screen. */
export function pastePoint({ state }: Editor, pointer?: Vector): Vector {
  if (pointer) return pointer
  const onScreen = { x: innerWidth / 2, y: innerHeight / 2 }
  return { x: (onScreen.x - state.panX) / state.zoom, y: (onScreen.y - state.panY) / state.zoom }
}

/** Draws text that is an SVG, as Figma copies one, in layers. Tells whether it was. */
export async function pasteSVGText(editor: Editor, text: string, pointer?: Vector) {
  const at = isSVGMarkup(text) && pastePoint(editor, pointer)
  return at !== false && editor.pasteSVG(text, at.x, at.y)
}
