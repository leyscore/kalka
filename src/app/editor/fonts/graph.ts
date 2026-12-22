import {
  collectGraphFontRequirements,
  fontManager,
  missingGraphFontScripts
} from '@kalka/core/text'
import type { SceneGraph } from '@kalka/scene-graph'

import { IS_TAURI } from '@/constants'

import { loadFont } from './load'

/** Forgets how the texts in these layers were drawn, so they are drawn again. */
function forgetTextPictures(graph: SceneGraph, layerIds: readonly string[]): void {
  const waiting = [...layerIds]
  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    const layer = graph.getNode(id)
    if (!layer) continue
    if (layer.type === 'TEXT') graph.setNodeFieldsRaw(id, { textPicture: null })
    waiting.push(...layer.childIds)
  }
}

/**
 * Loads the fonts these layers need, and others for the characters those lack. The texts wait for
 * them, then are drawn again. True when a font came, or was looked for as a stand-in.
 */
export async function ensureGraphFonts(
  graph: SceneGraph,
  layerIds: string[],
  renderer?: { invalidateAllPictures: () => void } | null
): Promise<boolean> {
  const loadedBefore = fontManager.generation()
  const somethingLoaded = () => fontManager.generation() !== loadedBefore
  fontManager.blockNodesUntilFontsResolve(layerIds)
  try {
    const needs = collectGraphFontRequirements(graph, layerIds)
    const faces = fontManager.collectFontKeys(graph, layerIds)
    await Promise.all(faces.map(([family, style]) => loadFont(family, style, needs.characters)))

    const scripts = missingGraphFontScripts(needs, { treatUnknownCoverageAsMissing: IS_TAURI })
    if (scripts.length === 0) {
      if (somethingLoaded()) forgetTextPictures(graph, layerIds)
      return somethingLoaded()
    }
    const standIns = await fontManager.ensureFallbackPack(scripts, needs.characters)
    if (Object.values(standIns).flat().length > 0) forgetTextPictures(graph, layerIds)
    return true
  } finally {
    fontManager.unblockNodes(layerIds)
    renderer?.invalidateAllPictures()
  }
}
