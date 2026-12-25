import { traceableImage, svgToVectorPaths } from '@kalka/core/vector'
import type { SceneNode } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import { keyOrAsk, tellDrawingFailure } from '@/app/editor/drawing-services/failure'
import { requestDrawing } from '@/app/editor/drawing-services/request'
import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

import { chosenVectorizer, vectorizeRequest } from './services'

/** Documents with a picture at the service: one at a time each, as every request is paid. */
const waiting = new WeakSet<EditorStore>()

/** The picture a layer shows, when it is nothing but a picture. */
function pictureOf(node: SceneNode | undefined): string | null {
  if (node?.type !== 'RECTANGLE' || node.childIds.length > 0) return null
  if (node.fills.length !== 1) return null
  const [fill] = node.fills
  return (fill.type === 'IMAGE' && fill.imageHash) || null
}

export function canVectorizeImageNode(store: EditorStore): boolean {
  const [id, ...others] = store.state.selectedIds
  if (!id || others.length > 0 || waiting.has(store)) return false
  return pictureOf(store.graph.getNode(id)) !== null
}

/** Sends a layer's picture to the chosen service and puts the drawing it returns in its place. */
async function redraw(store: EditorStore, id: string, picture: string): Promise<void> {
  const say = notificationMessages.get()
  const service = chosenVectorizer.value
  const key = await keyOrAsk(service)
  if (!key) return
  const bytes = store.graph.images.get(picture)
  if (!bytes) {
    toast.error(say.vectorizeImageMissing)
    return
  }

  toast.info(say.vectorizingImage)
  // The image is scaled and encoded with Skia, loaded the first time it is needed.
  await store.loadCanvasKit()
  const prepared = traceableImage(bytes, () => store.renderer?.ck ?? null)
  if (!prepared) throw new Error('Could not prepare this image for vectorization')
  const request = vectorizeRequest(service, prepared.png)
  const svg = await requestDrawing(drawingServiceOf(service), request, key)

  // The document stayed open to edits all that time.
  const node = store.graph.getNode(id)
  if (!node || pictureOf(node) !== picture) {
    throw new Error('The image changed before vectorization finished')
  }
  const drawing = svgToVectorPaths(svg, { width: node.width, height: node.height })
  if (!drawing?.paths.length) throw new Error('The vectorizer returned no editable paths')
  if (!store.replaceNodeWithVectorFrame(id, drawing)) {
    throw new Error('Could not replace this image with vector layers')
  }
  toast.info(say.imageConvertedToVectors)
}

export async function vectorizeImageNode(store: EditorStore, nodeId: string): Promise<void> {
  const picture = pictureOf(store.graph.getNode(nodeId))
  if (!picture || waiting.has(store)) return
  const service = chosenVectorizer.value
  const { name } = drawingServiceOf(service)
  waiting.add(store)
  try {
    await redraw(store, nodeId, picture)
  } catch (error) {
    const say = notificationMessages.get()
    tellDrawingFailure(service, error, (reason) =>
      say.vectorizeFailed({ provider: name, error: reason })
    )
  } finally {
    waiting.delete(store)
  }
}
