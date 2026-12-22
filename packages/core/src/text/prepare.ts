import type { SceneGraph } from '@kalka/scene-graph'

import { documentFontStatus, type DocumentFontStatus } from './font/status'
import { fontManager, type FontManager } from './fonts'
import { fontFamilyKey } from './inter'
import { collectGraphFontKeys, collectGraphFontRequirements } from './requirements'
import { missingGraphFontScripts } from './resolved-requirements'

/** Loads every font the text under some layers needs, and says how faithfully it will draw. */
export async function prepareGraphFonts(
  graph: SceneGraph,
  nodeIds: readonly string[]
): Promise<DocumentFontStatus> {
  const needed = collectGraphFontRequirements(graph, nodeIds)
  const faces = collectGraphFontKeys(graph, nodeIds)
  await Promise.all(
    faces.map(([family, style]) => fontManager.loadFont(family, style, needed.characters))
  )
  // Only fonts that are loaded can say which characters they lack.
  await fontManager.ensureFallbackPack(missingGraphFontScripts(needed), needed.characters)
  return documentFontStatus(graph, nodeIds)
}

/**
 * Loads a face a document's text names, as its `Inter` is the document's: in a document keeping
 * Figma's Inter, Inter 3.19.
 */
export function loadDocumentFont(
  { interVersion }: SceneGraph,
  family: string,
  style = 'Regular',
  load: FontManager['loadFont'] = fontManager.loadFont.bind(fontManager)
): Promise<ArrayBuffer | null> {
  return load(fontFamilyKey(family, interVersion), style)
}
