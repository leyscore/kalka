import type { Page } from '@playwright/test'

/** More files than the dev server ever sends for one page. */
const EVERY_FILE = 4096

/**
 * Makes the browser remember every file it loads, for a test to find the font module among them.
 * By itself it forgets those past the first 250, and the dev server sends more.
 */
export async function trackFontModuleResources(page: Page): Promise<void> {
  await page.addInitScript((files) => performance.setResourceTimingBufferSize(files), EVERY_FILE)
}
