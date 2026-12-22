import { delay } from 'es-toolkit'

import type { SceneGraph } from '@kalka/scene-graph'

import { documentFontStatus, type DocumentFontStatus } from './font/status'
import { fontManager, type FontManager } from './fonts'
import { fontFamilyKey } from './inter'
import {
  collectGraphFontKeys,
  collectGraphFontRequirements,
  collectNodeFontFaces
} from './requirements'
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

/** How long new text waits for its faces before it is measured without them. */
const FACE_WAIT_MS = 3000

/** Faces no source had when they were first asked for, which new text does not wait for again. */
const missingFaces = new Set<string>()

/**
 * Loads the faces the text of imported layers names and the page has not drawn yet, for the
 * document they go into. Whether some came: text measured before them has another font's widths.
 */
export async function loadNewFaces(
  imported: SceneGraph,
  interVersion: SceneGraph['interVersion']
): Promise<boolean> {
  const faces = new Map<string, { family: string; style: string }>()
  for (const node of imported.getAllNodes())
    for (const face of collectNodeFontFaces(node, interVersion)) {
      const key = `${face.family}|${face.style}`
      if (!missingFaces.has(key) && !fontManager.isStyleLoaded(face.family, face.style))
        faces.set(key, face)
    }
  if (faces.size === 0) return false
  let arrived = false
  const loads = [...faces].map(async ([key, { family, style }]) => {
    const data = await fontManager.loadFont(family, style).catch(() => null)
    if (data) arrived = true
    else missingFaces.add(key)
  })
  await Promise.race([Promise.all(loads), delay(FACE_WAIT_MS)])
  return arrived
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
