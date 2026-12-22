import { expect, test as base } from '@playwright/test'

import { FigmaHelper } from '#tests/helpers/figma'

/**
 * What Figma itself draws, to compare Kalka with. It needs Figma open on a design file, with its
 * debugging port on.
 */
const test = base.extend<object, { figma: FigmaHelper }>({
  figma: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures needed from here.
    async ({}, use) => {
      const figma = new FigmaHelper()
      await figma.connect()
      await use(figma)
      await figma.disconnect()
    },
    { scope: 'worker' }
  ]
})

test.beforeEach(async ({ figma }) => {
  await figma.deleteSelection()
  await figma.waitForRender()
})

test('an empty page', async ({ figma }) => {
  await expect(figma.canvas).toHaveScreenshot()
})

test('a rectangle, still selected', async ({ figma }) => {
  await figma.drawRect(200, 200, 200, 150)
  await expect(figma.canvas).toHaveScreenshot()
})
