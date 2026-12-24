import {
  clearTextPictures,
  collectGraphFontRequirements,
  fontManager,
  missingGraphFontScripts
} from '@kalka/core/text'
import type { SceneGraph } from '@kalka/scene-graph'

import { IS_TAURI } from '@/constants'

import { loadFont } from './load'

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
    await Promise.all(
      needs.faces.map(([family, style]) =>
        loadFont(family, style, { characters: needs.characters })
      )
    )

    const scripts = missingGraphFontScripts(needs, { treatUnknownCoverageAsMissing: IS_TAURI })
    if (scripts.length === 0) {
      if (somethingLoaded()) clearTextPictures(graph, layerIds)
      return somethingLoaded()
    }
    const standIns = await fontManager.ensureFallbackPack(scripts, { characters: needs.characters })
    if (Object.values(standIns).flat().length > 0) clearTextPictures(graph, layerIds)
    return true
  } finally {
    fontManager.unblockNodes(layerIds)
    renderer?.invalidateAllPictures()
  }
}
