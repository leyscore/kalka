import { ref, shallowRef } from 'vue'

import type { Stroke } from './area'
import type { LayerPicture } from './picture'

/** The window to paint on an image, opened from the bar under it or from its context menu. */
export const retouchDialog = {
  open: ref(false),
  picture: shallowRef<LayerPicture | null>(null),
  /** What is painted and asked, kept until it is done so that it can be tried again. */
  strokes: shallowRef<readonly Stroke[]>([]),
  wanted: ref('')
}

export function forgetRetouch(): void {
  retouchDialog.strokes.value = []
  retouchDialog.wanted.value = ''
}

export function openRetouch(picture: LayerPicture): void {
  if (retouchDialog.picture.value?.hash !== picture.hash) forgetRetouch()
  retouchDialog.picture.value = picture
  retouchDialog.open.value = true
}
