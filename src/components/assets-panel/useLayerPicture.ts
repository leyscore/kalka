import { useObjectUrl } from '@vueuse/core'
import { shallowRef, watch } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'
import { pageOf } from '@/app/editor/design-check/pages'

interface LayerPictureOptions {
  layerId: () => string | null
  /** The scale to draw at, from the layer's longest side. */
  scale: (longestSide: number) => number
  /** Leaves the last picture as it is, such as while it is scrolled out of view. */
  paused?: () => boolean
}

/**
 * A PNG of a layer, drawn again as the document changes. One drawing runs at a time: a change
 * that comes meanwhile starts the next, and the last picture stays up until that one is ready.
 */
export function useLayerPicture({ layerId, scale, paused = () => false }: LayerPictureOptions) {
  const editor = useEditorStore()
  const picture = shallowRef<Blob>()
  const drawing = shallowRef(false)
  let requests = 0

  async function draw(): Promise<Blob | undefined> {
    const id = layerId()
    const layer = id && editor.graph.getNode(id)
    if (!layer) return undefined
    const page = pageOf(editor.graph, layer.id) ?? editor.state.currentPageId
    const size = scale(Math.max(layer.width, layer.height, 1))
    try {
      const png = await editor.renderExportImage([layer.id], size, 'PNG', page)
      return png ? new Blob([new Uint8Array(png)], { type: 'image/png' }) : undefined
    } catch {
      // A layer the canvas cannot draw shows its icon instead.
      return undefined
    }
  }

  async function refresh() {
    requests += 1
    if (drawing.value) return
    drawing.value = true
    for (let answered = 0; answered !== requests;) {
      answered = requests
      const drawn = await draw()
      if (answered === requests) picture.value = drawn
    }
    drawing.value = false
  }

  watch(
    [layerId, () => scale(1), () => editor.state.sceneVersion, paused],
    () => {
      if (!paused()) void refresh()
    },
    { immediate: true, flush: 'post' }
  )

  return { url: useObjectUrl(picture), drawing }
}
