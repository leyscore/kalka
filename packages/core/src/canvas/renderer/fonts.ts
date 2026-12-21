import { clearTextPicture, type SceneNode } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer'
import {
  DEFAULT_FONT_FAMILY,
  SECTION_TITLE_FONT_FAMILY,
  SECTION_TITLE_FONT_URL
} from '#core/constants'
import { fontManager } from '#core/text/fonts'

/** Follows the layers whose text waits for fonts, and the pictures that stand in for it. */
export class AwaitedText {
  private readonly waiting = new Map<string, { node: SceneNode; demands: Set<string> }>()
  /** The font generation each layer's sent picture was first seen in. */
  private readonly pictures = new Map<string, { data: Uint8Array; generation: number }>()

  track(node: SceneNode, demand: string): void {
    const demands = this.waiting.get(node.id)?.demands ?? new Set()
    this.waiting.set(node.id, { node, demands: demands.add(demand) })
  }

  /** Whether the picture sent along for a layer's text was made with the fonts of `generation`. */
  isPictureCurrent({ id, textPicture: data }: SceneNode, generation: number): boolean {
    if (!data) {
      this.pictures.delete(id)
      return false
    }
    const seen = this.pictures.get(id)
    if (seen?.data === data) return seen.generation === generation
    this.pictures.set(id, { data, generation })
    return true
  }

  /** A demand of a layer was answered, for better or worse: its picture is out of date. */
  settle(nodeId: string, demand: string): void {
    const text = this.waiting.get(nodeId)
    if (text) {
      clearTextPicture(text.node)
      text.demands.delete(demand)
      if (text.demands.size === 0) this.waiting.delete(nodeId)
    }
    this.pictures.delete(nodeId)
  }
}

/**
 * Gives a renderer its own font provider, with Inter and the face of section titles in it, and
 * has text drawn again whenever a font it asked for arrives; `onArrived` is told each time.
 */
export async function loadRendererFonts(r: SkiaRenderer, onArrived?: () => void): Promise<void> {
  if (r.isDestroyed()) return
  r.onFontResolutionSettled = ({ key }, nodeIds) => {
    if (r.isDestroyed()) return
    r.syncFontGeneration()
    for (const id of nodeIds) {
      r.awaitedText.settle(id, key)
      r.invalidateNodePicture(id)
    }
    onArrived?.()
  }
  r.fontProvider?.delete()
  const provider = r.ck.TypefaceFontProvider.Make()
  r.fontProvider = provider
  fontManager.attachProvider(r.ck, provider)
  r.syncFontGeneration()

  const [title] = await Promise.all([
    fontManager.fetchBundledFont(SECTION_TITLE_FONT_URL).catch(() => null),
    fontManager.loadFont(DEFAULT_FONT_FAMILY, 'Regular')
  ])
  if (r.isDestroyed()) return
  if (title) {
    r.fontProvider.registerFont(title, SECTION_TITLE_FONT_FAMILY)
    // The page's own field renames section titles in the same face.
    fontManager.registerFontInBrowser(SECTION_TITLE_FONT_FAMILY, 'SemiBold', title)
  }
  r.fontsLoaded = true
  r.syncFontGeneration()
  r.invalidateAllPictures()
}
