import type { EditorContext } from '#core/editor/types'
import { computeAllLayouts } from '#core/layout'
import { fontManager } from '#core/text/fonts'
import { clearTextPictures, collectGraphFontRequirements } from '#core/text/requirements'
import { missingGraphFontScripts } from '#core/text/resolved-requirements'

export function createClipboardFontActions(ctx: EditorContext) {
  /** Loads the faces these layers' text is set in; the ones that could not be had. */
  async function loadFaces({ faces, characters }: ReturnType<typeof collectGraphFontRequirements>) {
    const loaded = await Promise.all(
      faces.map(([family, style]) => ctx.loadFont(family, style, { characters }))
    )
    return faces.filter((_, index) => loaded[index] === null)
  }

  /**
   * Loads the fonts of layers just added, which are not drawn until then, and lays the page out
   * again with them. Returns the faces that could not be loaded.
   */
  async function loadFontsForNodes(ids: string[]) {
    fontManager.blockNodesUntilFontsResolve(ids)
    try {
      const needed = collectGraphFontRequirements(ctx.graph, ids)
      const missing = await loadFaces(needed)
      const scripts = missingGraphFontScripts(needed)
      const fallbacks = await fontManager.ensureFallbackPack(scripts, {
        characters: needed.characters
      })
      // A picture of the text that came with it is still its best drawing while a face is missing.
      if (missing.length === 0 && scripts.every((script) => fallbacks[script]?.length))
        clearTextPictures(ctx.graph, ids)
      computeAllLayouts(ctx.graph, ctx.state.currentPageId)
      return missing
    } finally {
      fontManager.unblockNodes(ids)
      ctx.getRenderer()?.invalidateAllPictures()
      ctx.requestRender()
    }
  }

  return { loadFontsForNodes }
}
