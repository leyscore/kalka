import type { SceneGraph } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

/** The images these layers, and those inside them, are painted with and the document lacks. */
function missingImages(graph: SceneGraph, ids: readonly string[]): Set<string> {
  const missing = new Set<string>()
  const waiting = [...ids]
  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    const layer = graph.getNode(id)
    if (!layer) continue
    for (const { type, imageHash } of [...layer.fills, ...layer.strokes])
      if (type === 'IMAGE' && imageHash && !graph.images.has(imageHash)) missing.add(imageHash)
    waiting.push(...layer.childIds)
  }
  return missing
}

/**
 * A Figma copy names its images without holding them. Fetches them from the file they are in
 * when the app knows how, and tells it how many are still missing.
 */
export async function fetchFigmaImages(ctx: EditorContext, fileKey: string, ids: string[]) {
  const wanted = Array.from(missingImages(ctx.graph, ids))
  if (wanted.length === 0) return
  const fetchImages = ctx.resolveFigmaClipboardImages
  try {
    const images = await fetchImages?.(fileKey, wanted)
    for (const hash of wanted) {
      const bytes = images?.get(hash)
      if (bytes) ctx.graph.images.set(hash, bytes)
    }
  } catch (error) {
    console.warn('Failed to fetch Figma clipboard images', error)
  }
  const missing = missingImages(ctx.graph, ids).size
  if (missing === 0) return
  const fetchAttempted = Boolean(fetchImages)
  ctx.emitEditorEvent('clipboard:images-missing', { total: wanted.length, missing, fetchAttempted })
}
