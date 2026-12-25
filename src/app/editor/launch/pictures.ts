import { useObjectUrl } from '@vueuse/core'
import { shallowRef, watch, type Ref } from 'vue'

import { iconPicture, sharePicture } from '@kalka/core/io/formats/site'
import { loadCanvasKit } from '@kalka/vue'

import { BROWSER_DRAWING } from '@/app/document/export/dom-raster'
import type { EditorStore } from '@/app/editor/active-store'

/** The side of the tab icon as it is shown, on a dense screen. */
const ICON_SIDE = 64

/** A picture that the exported site will have: its icon, or what a page's links show. */
export interface LaunchPicture {
  layerId: string
  use: 'icon' | 'share' | 'page-top'
}

/** The address of a picture of the site as its export draws it, once it is drawn. */
export function useLaunchPicture(
  store: EditorStore,
  wanted: () => LaunchPicture | null
): Readonly<Ref<string | undefined>> {
  const picture = shallowRef<Blob | null>(null)
  watch(
    () => {
      const { layerId, use } = wanted() ?? {}
      return [layerId, use] as const
    },
    async ([layerId, use], _before, onCleanup) => {
      const superseded = new AbortController()
      onCleanup(() => superseded.abort())
      picture.value = null
      const skia = layerId ? await loadCanvasKit(store) : null
      const layer = layerId ? store.graph.getNode(layerId) : undefined
      if (!layer || !skia) return
      const context = { ...BROWSER_DRAWING, canvasKit: skia.ck, renderer: skia }
      const png =
        use === 'icon'
          ? await iconPicture(store.graph, layer, ICON_SIDE, context)
          : await sharePicture(store.graph, layer, use === 'share', context)
      if (!png || superseded.signal.aborted) return
      picture.value = new Blob([png.slice()], { type: 'image/png' })
    },
    { immediate: true }
  )
  return useObjectUrl(picture)
}
