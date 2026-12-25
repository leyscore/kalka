import type { Page } from '@playwright/test'

/** Picks one of the tools the toolbar keeps in its More tools menu. */
export async function pickMoreTool(
  page: Page,
  tool: 'insert-icon' | 'generate-image' | 'generate-svg' | 'compare' | 'brief'
): Promise<void> {
  await page.getByTestId('toolbar-more').click()
  await page.getByRole('menu').locator(`[data-tool="${tool}"]`).click()
}
