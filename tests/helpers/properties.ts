import type { Locator, Page } from '@playwright/test'

/** A section of the properties panel, by its title. */
export const propertySection = (page: Page, name: string): Locator =>
  page.getByRole('region', { name, exact: true })

const labelled = (property: string) => `[data-property=${JSON.stringify(property)}]`

export const propertyField = (page: Page, property: string): Locator =>
  page.locator(labelled(property))

/** The rows of a property that is a list, such as fills. */
export const propertyItems = (page: Page, property: string): Locator =>
  page.locator(`${labelled(property)}[data-index]`)

/** Shows a section that waits in the menu beside the layer's name until the layer uses it. */
export async function openLayerSection(page: Page, id: string): Promise<void> {
  await page.getByTestId('layer-more').click()
  await page.getByTestId(`open-section-${id}`).click()
}
