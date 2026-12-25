import type { EditorStore } from '@/app/editor/active-store'
import { tellDrawingFailure } from '@/app/editor/drawing-services/failure'
import { openGenerateFrom } from '@/app/editor/generate/dialog'
import { exampleOf } from '@/app/editor/generate/examples'
import { notificationMessages } from '@/app/i18n/notifications'

import { bytesOf, type LayerPicture } from './picture'

/** Opens Generate image with a layer's image as what the new one takes after. */
export async function startFromPicture(store: EditorStore, picture: LayerPicture): Promise<void> {
  try {
    openGenerateFrom(await exampleOf(bytesOf(store, picture), picture.name))
  } catch (error) {
    const say = notificationMessages.get()
    tellDrawingFailure(null, error, (reason) => say.imageRetouchFailed({ error: reason }))
  }
}
