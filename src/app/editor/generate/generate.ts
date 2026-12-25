import type { EditorStore } from '@/app/editor/active-store'
import { keyOrAsk, tellDrawingFailure } from '@/app/editor/drawing-services/failure'
import {
  jsonRequest,
  requestPicture,
  type DrawingRequest
} from '@/app/editor/drawing-services/request'
import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { countUsage } from '@/app/usage'

import { generateDialog } from './dialog'
import { kindOf, type GeneratedKind } from './kinds'
import type { GenerativeModel } from './models'
import { chosenShape, type ImageShape } from './shapes'

const LONGEST_NAME = 40

/** The best models think for minutes before they draw. */
const PATIENCE_MS = 300_000

export function generationRequest(
  { endpoint, ask }: GenerativeModel,
  prompt: string,
  shape: ImageShape
): DrawingRequest {
  return { endpoint, patienceMs: PATIENCE_MS, ...jsonRequest(ask(prompt, shape)) }
}

/**
 * Has the model chosen for this kind draw what is asked, and puts it in the document in the
 * middle of the view. The person goes on working meanwhile, and what was asked stays in the
 * dialog until it is drawn.
 */
export async function generate(
  store: EditorStore,
  kind: GeneratedKind,
  asked: string
): Promise<void> {
  const prompt = asked.trim()
  if (!prompt) return
  const say = notificationMessages.get()
  const { choice, noun, place } = kindOf(kind)
  const model = choice.model.value
  const { name, service } = model
  const request = generationRequest(model, prompt, chosenShape.value)
  try {
    const key = await keyOrAsk(service)
    if (!key) return
    const progress = toast.startProgress(say.modelDrawing({ model: name }))
    const drawn = await requestPicture(drawingServiceOf(service), request, key, noun).finally(
      progress.dismiss
    )
    countUsage({ provider: service, model: model.id, conversation: null, replies: 1 })
    if (!(await place(store, drawn, prompt.slice(0, LONGEST_NAME).trim()))) {
      throw new Error(`The answer is not an ${noun} that can be read`)
    }
    const { prompts } = generateDialog
    if (prompts.value[kind].trim() === prompt) prompts.value[kind] = ''
    toast.info(kind === 'svg' ? say.svgGenerated : say.imageGenerated)
  } catch (error) {
    tellDrawingFailure(error, (reason) => say.modelDrawFailed({ model: name, error: reason }))
  }
}
