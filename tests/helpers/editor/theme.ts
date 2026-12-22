import { expect, type Page } from '@playwright/test'

import type * as AppTheme from '@/app/shell/theme'

export type Theme = 'light' | 'dark'

/** Changes the theme of an open app, as Appearance in Settings does, and waits for it to show. */
export async function wear(page: Page, theme: Theme): Promise<void> {
  await page.evaluate(async (chosen) => {
    const path = '/src/app/shell/theme.ts'
    const { setAppTheme }: typeof AppTheme = await import(path)
    setAppTheme(chosen)
  }, theme)
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
}
