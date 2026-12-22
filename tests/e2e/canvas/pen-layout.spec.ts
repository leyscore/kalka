import { expect, test } from '@playwright/test'

import { openInWindow } from '#tests/helpers/editor/documents'
import { place } from '#tests/helpers/editor/layout'
import { openEditor } from '#tests/helpers/editor/session'

test('a Pen frame that gives no direction lays its layers out in a row', async ({ page }) => {
  const editor = await openEditor(page, '/?test&no-chrome&no-rulers')
  await openInWindow(page, 'pen-layout-defaults.pen')

  const section = { layoutMode: 'HORIZONTAL', width: 1440, height: 564 }
  expect(await editor.layer('section')).toMatchObject(section)
  expect(await editor.layer('fixed-child')).toMatchObject(place(80, 72, 620, 420))
  expect(await editor.layer('fill-child')).toMatchObject(place(756, 72, 604, 420))
  editor.expectNoCrash()
})
