import { preprocessForVectorize, svgToVectorPaths } from '@kalka/core/vector'
import type { SceneNode } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { openSettings } from '@/app/settings/open'
import { toast } from '@/app/shell/ui'

import { vectorizerKeys } from './keys'
import { requestDrawing, VectorizerKeyError } from './request'
import { chosenVectorizer, vectorizerOf } from './services'

const LONGEST_REASON = 240

/** Documents with a picture at the service: one at a time each, as every request is paid. */
const waiting = new WeakSet<EditorStore>()

/** The picture a layer shows, when it is nothing but a picture. */
function pictureOf(node: SceneNode | undefined): string | null {
  if (node?.type !== 'RECTANGLE' || node.childIds.length > 0) return null
  const [fill, ...others] = node.fills
  if (others.length > 0 || fill?.type !== 'IMAGE') return null
  return fill.imageHash || null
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
  const vectorizer = vectorizerOf(service)
  const key = await vectorizerKeys.read(service)
  if (!key) {
    toast.error(say.vectorizeCredentialRequired({ provider: vectorizer.name }))
    openSettings('media')
    return
  }
  const bytes = store.graph.images.get(picture)
  if (!bytes) {
    toast.error(say.vectorizeImageMissing)
    return
  }

  toast.info(say.vectorizingImage)
  // The image is scaled and encoded with Skia, loaded the first time it is needed.
  await store.loadCanvasKit()
  const prepared = preprocessForVectorize(bytes, () => store.renderer?.ck ?? null)
  if (!prepared) throw new Error('Could not prepare this image for vectorization')
  const svg = await requestDrawing(vectorizer, prepared.pngBytes, key)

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

function tellFailure(error: unknown, provider: string): void {
  const say = notificationMessages.get()
  if (error instanceof VectorizerKeyError) {
    toast.error(say.vectorizeCredentialFailed({ error: error.message }))
    openSettings('media')
    return
  }
  const reason = error instanceof Error ? error.message : 'Vectorization failed'
  const shown = reason.length > LONGEST_REASON ? `${reason.slice(0, LONGEST_REASON)}…` : reason
  toast.error(say.vectorizeFailed({ provider, error: shown || 'Network request failed' }))
}

export async function vectorizeImageNode(store: EditorStore, nodeId: string): Promise<void> {
  const picture = pictureOf(store.graph.getNode(nodeId))
  if (!picture || waiting.has(store)) return
  const { name } = vectorizerOf(chosenVectorizer.value)
  waiting.add(store)
  try {
    await redraw(store, nodeId, picture)
  } catch (error) {
    tellFailure(error, name)
  } finally {
    waiting.delete(store)
  }
}
