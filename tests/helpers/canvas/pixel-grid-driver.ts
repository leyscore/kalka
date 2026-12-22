import type { Page } from '@playwright/test'

import type * as PixelGrid from '#tests/helpers/canvas/pixel-grid'

import { editorStore } from '../editor/store'

/** What the pixel grid spec does and reads. `page` is asked for each time: it opens later. */
export const pixelGridDriver = (page: () => Page) => ({
  /** Puts a rectangle 40 pixels of the screen inside the canvas's corner, seen at `zoom`. */
  async showAtZoom(zoom: number) {
    const store = await editorStore(page())
    await store.evaluate(async (editor, at) => {
      const module = '/tests/helpers/canvas/pixel-grid.ts'
      const scene: typeof PixelGrid = await import(module)
      scene.createPixelGridScene(editor.graph, editor.state.currentPageId)
      Object.assign(editor.state, { zoom: at, panX: 40, panY: 40 })
      editor.clearSelection()
      editor.requestRender()
    }, zoom)
  },

  devicePixelRatio: () => page().evaluate(() => window.devicePixelRatio),

  snapsToPixelGrid: async () =>
    (await editorStore(page())).evaluate(({ state }) => state.snappingPreferences.pixelGrid)
})
