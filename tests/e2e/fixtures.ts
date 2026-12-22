import { expect, test, type Locator, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { boxOf } from '#tests/helpers/editor/session'

export { expect, test }

/** The editor a spec file opens before its first test. */
class SharedEditor {
  #canvas: CanvasHelper | undefined

  get canvas(): CanvasHelper {
    if (!this.#canvas) throw new Error('The editor opens once the first test starts')
    return this.#canvas
  }

  get page(): Page {
    return this.canvas.page
  }

  async open(page: Page, url: string): Promise<void> {
    await page.goto(url)
    this.#canvas = new CanvasHelper(page)
    await this.#canvas.waitForInit()
  }

  async close(): Promise<void> {
    await this.#canvas?.page.close()
  }
}

/** One editor for every test of a file, which run in order and find what the last one left. */
export function useEditorSetup(url = '/'): SharedEditor {
  const editor = new SharedEditor()
  test.describe.configure({ mode: 'serial' })
  test.beforeAll(async ({ browser }) => editor.open(await browser.newPage(), url))
  test.afterAll(() => editor.close())
  return editor
}

/** The same, with every layer of the page deleted before each test. */
export function useEditorSetupWithClear(url = '/'): SharedEditor {
  const editor = useEditorSetup(url)
  test.beforeEach(() => editor.canvas.clearCanvas())
  return editor
}

/** Checks that no edge of an element is out of the window. */
export async function expectInViewport(page: Page, locator: Locator): Promise<void> {
  const { x, y, width, height } = await boxOf(locator)
  const screen = page.viewportSize()
  if (!screen) throw new Error('The window has no size')
  expect(Math.min(x, y)).toBeGreaterThanOrEqual(0)
  expect(x + width).toBeLessThanOrEqual(screen.width)
  expect(y + height).toBeLessThanOrEqual(screen.height)
}
