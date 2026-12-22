import { limitAsync } from 'es-toolkit/promise'

import type { EditorContext } from '#core/editor/types'
import { fontManager } from '#core/text/fonts'
import { cssFontFamily } from '#core/text/inter'
import { collectGraphFontRequirements } from '#core/text/requirements'
import { missingGraphFontScripts } from '#core/text/resolved-requirements'

import type { PreparePageOptions } from './loading'

const MAX_CONCURRENT_FONT_LOADS = 4

/**
 * Loads the faces that layers are set in and a fallback for each script those lack. The layers'
 * text waits meanwhile; once all of it has a font, the pictures saved with the file are dropped.
 */
export async function loadLayerFonts(
  ctx: EditorContext,
  pageName: string,
  layerIds: string[],
  { onProgress, signal }: Pick<PreparePageOptions, 'onProgress' | 'signal'>
): Promise<void> {
  const { graph } = ctx
  const faces = fontManager.collectFontKeys(graph, layerIds)
  const requirements = collectGraphFontRequirements(graph, layerIds)
  const { characters } = requirements

  async function loadFaces(): Promise<boolean> {
    let loaded = 0
    const report = (detail: string) =>
      onProgress?.({ phase: 'resolving-fonts', detail, completed: loaded, total: faces.length })
    report(pageName)
    const load = limitAsync(async ([family, style]: [string, string]) => {
      signal?.throwIfAborted()
      const face = await ctx.loadFont(family, style, characters, signal)
      signal?.throwIfAborted()
      loaded++
      report(`${cssFontFamily(family)} ${style}`)
      return face !== null
    }, MAX_CONCURRENT_FONT_LOADS)
    const found = await Promise.all(faces.map(load))
    signal?.throwIfAborted()
    return found.every(Boolean)
  }

  async function loadFallbacks(): Promise<boolean> {
    const scripts = missingGraphFontScripts(requirements)
    const report = (completed: number) =>
      onProgress?.({
        phase: 'resolving-fallbacks',
        detail: pageName,
        completed,
        total: scripts.length
      })
    report(0)
    const pack = await fontManager.ensureFallbackPack(scripts, characters, signal)
    signal?.throwIfAborted()
    report(scripts.length)
    return scripts.every((script) => (pack[script]?.length ?? 0) > 0)
  }

  fontManager.blockNodesUntilFontsResolve(layerIds)
  try {
    const hasFaces = await loadFaces()
    const hasFallbacks = await loadFallbacks()
    if (!hasFaces || !hasFallbacks) return
    for (const { id, type } of requirements.nodes)
      if (type === 'TEXT') graph.setNodeFieldsRaw(id, { textPicture: null })
  } finally {
    fontManager.unblockNodes(layerIds)
    ctx.getRenderer()?.invalidateAllPictures()
  }
}
