import type { Locator, Page } from '@playwright/test'

export type StoryTheme = 'light' | 'dark'

/** Opens one story by itself, and returns the box it is drawn in. */
export async function openStory(page: Page, id: string, theme?: StoryTheme): Promise<Locator> {
  const globals = theme ? `&globals=theme:${theme}` : ''
  await page.goto(`/iframe.html?id=${id}&viewMode=story${globals}`)
  return page.locator('#storybook-root')
}
