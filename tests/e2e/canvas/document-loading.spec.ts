import { expect, test } from '@playwright/test'

import { openEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'
import { wear } from '#tests/helpers/editor/theme'

test('a document being opened says what it waits for and how far it is', async ({ page }) => {
  await openEditor(page, '/?test&no-chrome&no-rulers')
  const store = await editorStore(page)
  await store.evaluate(({ preparationController }) => {
    const phase = 'resolving-fonts'
    const opening = { kind: 'document-open', phase, subject: 'example.fig' } as const
    preparationController
      .begin(opening)
      .update({ phase, detail: 'Geist SemiBold', completed: 7, total: 12, unit: 'fonts' })
  })

  const loading = page.getByRole('status').and(page.getByTestId('canvas-loading'))
  await expect(loading).toContainText('Geist SemiBold')
  const bar = loading.getByRole('progressbar')
  // Seven fonts of twelve.
  await expect(bar).toHaveAttribute('aria-valuenow', '58')
  for (const theme of ['light', 'dark'] as const) {
    await wear(page, theme)
    await expect(bar).toHaveScreenshot(`loading-brand-${theme}.png`, {
      maxDiffPixels: 0,
      threshold: 0.1
    })
  }

  await store.evaluate(({ preparationController }) => preparationController.dispose())
  await expect(loading).toBeHidden()
})
