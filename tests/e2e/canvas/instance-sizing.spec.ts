import { test } from '@playwright/test'

import type * as SizingScene from '#tests/helpers/canvas/instance-sizing'
import { expectPicture } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'

test.use({ viewport: { width: 900, height: 700 } })

const editor = useEditor('/?test&no-chrome&no-rulers')

test('a note that fills a column narrower than its component wraps to it', async () => {
  const store = await editorStore(editor.page)
  // The scene is built in the page, where the layout engine and its fonts are.
  await store.evaluate(async (open) => {
    const path = '/tests/helpers/canvas/instance-sizing.ts'
    const scene: typeof SizingScene = await import(path)
    const made = await scene.createInstanceSizingScene(open.graph, open.state.currentPageId)
    await open.loadFontsForNodes(Object.values(made))
    open.zoomToFit()
    open.requestRender()
  })
  await editor.waitForStillView()
  await editor.canvas.waitForRender()
  await expectPicture(editor, 'instance-fill-sizing')
})
