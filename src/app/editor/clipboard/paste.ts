import type { Editor } from '@kalka/core/editor'
import { isSVGMarkup } from '@kalka/core/io'
import { collectGraphFontKeys } from '@kalka/core/text'
import { DEFAULT_FONT_FAMILY } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { pageFontFaces } from '@/app/document/io/web/fonts'
import { addCatalogueFont, catalogueFamilies } from '@/app/editor/fonts/project'

import { addSnapshotBreakpoints, splitSnapshotBreakpoints } from './breakpoints'
import { externalHTMLAsDesignClipboard, isExternalHTML } from './external-html'
import { registerPastedFonts } from './fonts'
import { matchingClipboardSnapshot } from './memory'

export async function pasteClipboardHTML(
  editor: Editor,
  html: string,
  cursorPos?: Vector,
  options: Parameters<Editor['pasteFromHTML']>[2] = {}
): Promise<void> {
  const snapshot = matchingClipboardSnapshot(html)
  if (snapshot) {
    await editor.pasteSnapshot(snapshot, cursorPos, options)
    return
  }
  // Markup from a web page or a code editor becomes editable layers.
  if (!isExternalHTML(html)) {
    await editor.pasteFromHTML(html, cursorPos, options)
    return
  }
  // A page copied at several widths pastes as an artboard with a breakpoint for each.
  const { html: widest, breakpoints } = splitSnapshotBreakpoints(html)
  // The page's own fonts, when the copy carries them, draw its text on the canvas.
  registerPastedFonts(widest)
  const design = await externalHTMLAsDesignClipboard(widest)
  await editor.pasteFromHTML(design ?? widest, cursorPos, options)
  const pasted = [...editor.state.selectedIds]
  const [primaryId] = pasted
  if (design && breakpoints.length > 0 && pasted.length === 1 && primaryId) {
    await addSnapshotBreakpoints(editor, primaryId, breakpoints)
  }
  // The fonts the copy carries are kept with the document, as an imported page's are, so they
  // still draw once it is reopened or shared.
  for (const font of await pageFontFaces(widest))
    if (!editor.graph.fonts.has(font.family)) editor.graph.setProjectFont(font)
  void keepCatalogueFonts(editor, pasted)
}

/**
 * The families pasted text uses that the copy only linked, kept with the document from the free
 * catalogue when it has them, as the missing-fonts banner would offer: a page's own fonts come
 * along with it, without a notice to act on.
 */
async function keepCatalogueFonts(editor: Editor, ids: readonly string[]): Promise<void> {
  const families = new Set(
    collectGraphFontKeys(editor.graph, ids)
      .map(([family]) => family)
      .filter((family) => family !== DEFAULT_FONT_FAMILY && !editor.graph.fonts.has(family))
  )
  if (families.size === 0) return
  const found = await catalogueFamilies([...families])
  for (const font of found.values()) await addCatalogueFont(editor, font).catch(() => undefined)
}

/** Where a paste without a copied position goes: the cursor, else the middle of the view. */
export function pastePoint(editor: Editor, cursorPos?: Vector): Vector {
  const { panX, panY, zoom } = editor.state
  return (
    cursorPos ?? {
      x: (-panX + window.innerWidth / 2) / zoom,
      y: (-panY + window.innerHeight / 2) / zoom
    }
  )
}

/** Paste SVG markup, such as Figma's Copy as SVG, as layers; false when the text is not SVG. */
export async function pasteSVGText(
  editor: Editor,
  text: string,
  cursorPos?: Vector
): Promise<boolean> {
  if (!isSVGMarkup(text)) return false
  const { x, y } = pastePoint(editor, cursorPos)
  return editor.pasteSVG(text, x, y)
}
