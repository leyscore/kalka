import type { Page } from '@playwright/test'

/** The one model of the test catalog: seeing its name tells that the catalog has loaded. */
export const CATALOG_ONLY_MODEL = 'Catalog Test Model'

/** Answers for models.dev, so that the models on offer do not depend on what it lists today. */
export async function routeModelCatalog(page: Page): Promise<void> {
  const model = {
    name: CATALOG_ONLY_MODEL,
    release_date: '2026-01-01',
    tool_call: true,
    attachment: true,
    modalities: { output: ['text'] },
    limit: { output: 16_384 },
    // Two dollars for a million tokens read, which the usage page adds up.
    cost: { input: 2, output: 8, cache_read: 0.5 }
  }
  const catalog = { openrouter: { models: { 'test/catalog-model': model } } }
  await page.route('https://models.dev/api.json', (route) => route.fulfill({ json: catalog }))
}
