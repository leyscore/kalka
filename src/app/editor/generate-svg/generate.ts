import type { EditorStore } from '@/app/editor/active-store'
import { keyOrAsk, tellDrawingFailure } from '@/app/editor/drawing-services/failure'
import { requestDrawing } from '@/app/editor/drawing-services/request'
import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { countUsage } from '@/app/usage'

import { generateSVGDialog } from './dialog'
import { generationRequest, svgModelOf, type SVGModelID } from './models'

const LONGEST_NAME = 40

/** Draws and places; false when the answer holds nothing that can be drawn. */
async function draw(
  store: EditorStore,
  prompt: string,
  id: SVGModelID,
  key: string
): Promise<boolean> {
  const { service } = svgModelOf(id)
  const request = generationRequest(id, prompt)
  const svg = await requestDrawing(drawingServiceOf(service), request, key)
  countUsage({ provider: service, model: id, conversation: null, replies: 1 })
  // Where the person looks now: the drawing can take minutes.
  const { x, y } = store.viewportCanvasCenter()
  const name = prompt.slice(0, LONGEST_NAME).trim()
  return store.pasteSVG(svg, x, y, { name, label: 'Generate SVG', transparent: true })
}

/**
 * Has a model draw what is asked and puts it in the document as layers, in the middle of the view.
 * The person goes on working meanwhile, and what was asked stays in the dialog until it is drawn.
 */
export async function generateSVG(
  store: EditorStore,
  asked: string,
  id: SVGModelID
): Promise<void> {
  const prompt = asked.trim()
  if (!prompt) return
  const say = notificationMessages.get()
  const { name: model, service } = svgModelOf(id)
  try {
    const key = await keyOrAsk(service)
    if (!key) return
    const progress = toast.startProgress(say.generatingSVG({ model }))
    const drawn = await draw(store, prompt, id, key).finally(progress.dismiss)
    if (!drawn) throw new Error('The answer is not an SVG that can be drawn')
    if (generateSVGDialog.prompt.value.trim() === prompt) generateSVGDialog.prompt.value = ''
    toast.info(say.svgGenerated)
  } catch (error) {
    tellDrawingFailure(error, (reason) => say.generateSVGFailed({ model, error: reason }))
  }
}
