import type { EditorStore } from '@/app/editor/active-store'
import { tellDrawingFailure } from '@/app/editor/drawing-services/failure'
import { drawingKeyOrigins } from '@/app/editor/drawing-services/keys'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { countUsage } from '@/app/usage'

import { generateDialog } from './dialog'
import { kindOf, type GeneratedKind } from './kinds'
import { modelFromImages } from './models'
import { paidDrawing } from './paid'
import { keyedService, paymentOf } from './payers'
import { chosenShape, type ImageShape } from './shapes'
import { fillSpot, type Spot } from './spot'
import { inStyle, type StyleChoice } from './styles'

const LONGEST_NAME = 40

const afterExamples = (prompt: string): string =>
  `${prompt}\n\nTake after the attached images: keep what they show of the subject, the colors, the light and the style, except where the words above ask for something else.`

/**
 * Has the model chosen for this kind draw what is asked, and puts it in the document in the
 * spot it is for, or in the middle of the view. The person goes on working meanwhile, and what
 * was asked stays in the dialog until it is drawn.
 */
export async function generate(
  store: EditorStore,
  kind: GeneratedKind,
  asked: string,
  {
    shape = chosenShape.value,
    spot = null,
    style = 'auto',
    examples = []
  }: {
    shape?: ImageShape
    spot?: Spot | null
    style?: StyleChoice
    /** Images to take after, as data URLs. */
    examples?: readonly string[]
  } = {}
): Promise<void> {
  const prompt = asked.trim()
  if (!prompt) return
  const say = notificationMessages.get()
  const { choice, noun, place } = kindOf(kind)
  const fromImages = examples.length > 0
  const model = fromImages ? modelFromImages(choice) : choice.model.value
  const { name } = model
  const payment = paymentOf(model, await drawingKeyOrigins(), fromImages)
  try {
    const words = inStyle(style, prompt)
    const brief = fromImages
      ? { prompt: afterExamples(words), shape, sources: { images: examples } }
      : { prompt: words, shape }
    const draw = await paidDrawing(payment, brief, noun)
    if (!draw) return
    const progress = toast.startProgress(say.modelDrawing({ model: name }))
    const drawn = await draw().finally(progress.dismiss)
    countUsage({ provider: payment.payer, model: model.id, conversation: null, replies: 1 })
    // The spot may have been deleted meanwhile.
    const placed =
      spot && store.graph.getNode(spot.id)
        ? await fillSpot(store, spot, drawn)
        : await place(store, drawn, prompt.slice(0, LONGEST_NAME).trim())
    if (!placed) {
      throw new Error(`The answer is not an ${noun} that can be read`)
    }
    const { prompts, examples: shown } = generateDialog
    if (prompts.value[kind].trim() === prompt) {
      prompts.value[kind] = ''
      if (kind === 'image') shown.value = []
    }
    toast.info(kind === 'svg' ? say.svgGenerated : say.imageGenerated)
  } catch (error) {
    tellDrawingFailure(keyedService(payment.payer), error, (reason) =>
      say.modelDrawFailed({ model: name, error: reason })
    )
  }
}
