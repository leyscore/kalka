import { expect, test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { imagePaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()

test('an image paint with no image yet shows a checkerboard, not nothing', async () => {
  const { imageHash: _, ...noImage } = imagePaint('', 'FILL')
  const { Photo } = await editor.arrange([
    {
      ...box('Artboard', 300, 300),
      type: 'FRAME',
      holds: [{ ...box('Photo', 100, 100, 20, 20), fills: [noImage] }]
    }
  ])
  const photo = editor.page
    .frameLocator('iframe[data-kalka-artboard]')
    .locator(`[data-kalka-id="${Photo}"]`)
  await expect(photo).toHaveCSS('background-image', /conic-gradient/)
})
