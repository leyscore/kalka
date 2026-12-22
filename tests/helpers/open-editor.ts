import type { Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

const PHONE = { width: 390, height: 844 }

/** An empty document in the editor, ready to use, on a phone's screen when asked. */
export async function openEditor(page: Page, screen: 'desktop' | 'phone' = 'desktop') {
  if (screen === 'phone') await page.setViewportSize(PHONE)
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  return canvas
}
