import { shallowReactive } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'
import { keyOrAsk, tellDrawingFailure } from '@/app/editor/drawing-services/failure'
import { drawingKeyOrigins } from '@/app/editor/drawing-services/keys'
import { requestPicture, withKey } from '@/app/editor/drawing-services/request'
import { drawingServiceOf, type DrawingServiceID } from '@/app/editor/drawing-services/services'
import { imageModels } from '@/app/editor/generate/image-models'
import { modelFromImages } from '@/app/editor/generate/models'
import { paidDrawing } from '@/app/editor/generate/paid'
import { keyedService, paymentOf } from '@/app/editor/generate/payers'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { countUsage } from '@/app/usage'

import type { Stroke } from './area'
import { removalOf, removerOf } from './background'
import { changeOf } from './change'
import { enlargementOf, type Enlargement } from './enlarge'
import { bytesOf, replacePicture, type LayerPicture } from './picture'
import type { Retouching } from './service'

/** Documents with an image at a service: one at a time each, as every request is paid. */
const busy = shallowReactive(new WeakSet<EditorStore>())

export const isRetouching = (store: EditorStore): boolean => busy.has(store)

/** Says through `sentTo` whose key it draws with, for one that is refused to be asked again. */
type Work = (sentTo: (service: DrawingServiceID | null) => void) => Promise<boolean>

/** Runs one retouch of a document, and tells how it went; `work` says whether anything changed. */
async function retouch(store: EditorStore, { name }: LayerPicture, work: Work): Promise<boolean> {
  if (busy.has(store)) return false
  const say = notificationMessages.get()
  busy.add(store)
  let service: DrawingServiceID | null = null
  try {
    if (!(await work((id) => (service = id)))) return false
    const undo = { label: say.undo, run: () => store.undoAction() }
    toast.info(say.imageRetouched({ layer: name }), undo)
    return true
  } catch (error) {
    tellDrawingFailure(service, error, (reason) => say.imageRetouchFailed({ error: reason }))
    return false
  } finally {
    busy.delete(store)
  }
}

interface Asked {
  service: DrawingServiceID
  /** Counted under this name in the usage. */
  tool: string
  saying: string
  /** The request, and what is made of the answer; only once there is a key to send it with. */
  prepare: () => Promise<Retouching>
}

/** Asks a service with the person's key; null when there is none, which they are told. */
async function asked({
  service,
  tool,
  saying,
  prepare
}: Asked): Promise<Uint8Array<ArrayBuffer> | null> {
  const key = await keyOrAsk(service)
  if (!key) return null
  const progress = toast.startProgress(saying)
  try {
    const { request, apply } = await prepare()
    const source = drawingServiceOf(service)
    const drawn = await requestPicture(source, withKey(source, request, key), 'image')
    countUsage({ provider: service, model: tool, conversation: null, replies: 1 })
    return await apply(drawn)
  } finally {
    progress.dismiss()
  }
}

/** Leaves only the subject of a layer's image. */
export function removeBackground(store: EditorStore, picture: LayerPicture): Promise<boolean> {
  return retouch(store, picture, async (sentTo) => {
    const service = removerOf(await drawingKeyOrigins())
    sentTo(service)
    const cutOut = await asked({
      service,
      tool: 'remove-background',
      saying: notificationMessages.get().removingBackground,
      prepare: () => removalOf(service, bytesOf(store, picture))
    })
    if (cutOut) replacePicture(store, picture, cutOut, { label: 'Remove background' })
    return cutOut !== null
  })
}

/** Has a layer's image drawn with more pixels; the layer keeps its size, and tiles keep theirs. */
export function enlargePicture(
  store: EditorStore,
  picture: LayerPicture,
  factor: Enlargement
): Promise<boolean> {
  return retouch(store, picture, async (sentTo) => {
    sentTo('fal')
    const larger = await asked({
      service: 'fal',
      tool: 'enlarge',
      saying: notificationMessages.get().enlargingImage,
      prepare: () => enlargementOf(bytesOf(store, picture), factor)
    })
    if (larger) {
      replacePicture(store, picture, larger, {
        label: 'Enlarge image',
        change: ({ imageScaleMode, scale }) =>
          imageScaleMode === 'TILE' ? { scale: (scale || 1) / factor } : {}
      })
    }
    return larger !== null
  })
}

/** Has what is painted on a layer's image erased, or changed into what is `wanted`. */
export function changePicture(
  store: EditorStore,
  picture: LayerPicture,
  strokes: readonly Stroke[],
  wanted: string
): Promise<boolean> {
  return retouch(store, picture, async (sentTo) => {
    const model = modelFromImages(imageModels)
    const payment = paymentOf(model, await drawingKeyOrigins(), true)
    sentTo(keyedService(payment.payer))
    const { brief, apply } = await changeOf(bytesOf(store, picture), strokes, wanted)
    const draw = await paidDrawing(payment, brief, 'image')
    if (!draw) return false
    const progress = toast.startProgress(
      notificationMessages.get().modelDrawing({ model: model.name })
    )
    try {
      const drawn = await draw()
      countUsage({ provider: payment.payer, model: model.id, conversation: null, replies: 1 })
      const label = wanted.trim() ? 'Change part of image' : 'Erase part of image'
      replacePicture(store, picture, await apply(drawn), { label })
    } finally {
      progress.dismiss()
    }
    return true
  })
}
