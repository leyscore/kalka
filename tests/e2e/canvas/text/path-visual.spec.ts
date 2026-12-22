import { test } from '@playwright/test'

import { openInWindow } from '#tests/helpers/editor/documents'
import { expectPicture } from '#tests/helpers/editor/picture'
import { openEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'

test('text around a circle is drawn along it, and outlined once selected', async ({ page }) => {
  // The file is large.
  test.setTimeout(90_000)
  const editor = await openEditor(page, '/?test&no-chrome&no-rulers')
  await openInWindow(page, 'circle-text.fig')

  const store = await editorStore(page)
  await store.evaluate((open) => {
    const circle = [...open.graph.getAllNodes()].find(({ name }) => name === 'ArnoCoenen.art')
    if (!circle) throw new Error('The file has no text around a circle')
    open.select([circle.id])
    open.zoomToSelection()
    open.requestRender()
  })
  await editor.waitForStillView()
  await editor.canvas.waitForRender()
  await expectPicture(editor, 'text-path-rendering-and-selection')
  editor.expectNoCrash()
})
