import { expect, test } from '@playwright/test'

import { openInWindow } from '#tests/helpers/editor/documents'
import { expectPicture } from '#tests/helpers/editor/picture'
import { openEditor } from '#tests/helpers/editor/session'

test('colors and fonts that a Pen file keeps in variables show as plain ones', async ({ page }) => {
  const editor = await openEditor(page, '/?test&no-chrome&no-rulers')
  await openInWindow(page, 'pen-variables.pen')
  for (const id of ['literal-text', 'plain-text', 'dashed-text']) {
    expect((await editor.layer(id)).fontFamily).toBe('Noto Naskh Arabic')
  }

  await editor.select()
  await editor.lookAt({ zoom: 1, panX: 0, panY: 0 })
  await editor.canvas.waitForRender()
  await expectPicture(editor, 'pen-variable-colors-and-fonts', {}, [860, 300])
  editor.expectNoCrash()
})
