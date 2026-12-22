import { chromium, type Browser, type Page } from '@playwright/test'

/** Figma's own debugging port, once started with `bun run figma:debug`. */
const FIGMA = 'http://localhost:9222'

/** The file open in the Figma app, to draw in and compare with. */
export class FigmaHelper {
  private browser?: Browser
  private editor?: Page

  async connect(): Promise<void> {
    this.browser = await chromium.connectOverCDP(FIGMA)
    const windows = this.browser.contexts().flatMap((context) => context.pages())
    this.editor = windows.find((window) => window.url().includes('figma.com/design'))
    if (!this.editor) throw new Error('Open a design file in Figma first')
  }

  async disconnect(): Promise<void> {
    await this.browser?.close()
  }

  get page(): Page {
    if (!this.editor) throw new Error('Not connected to Figma')
    return this.editor
  }

  get canvas() {
    return this.page.locator('canvas.gpu-view-content')
  }

  /** Figma does not say when it has drawn. */
  waitForRender(): Promise<void> {
    return this.page.waitForTimeout(500)
  }

  async drawRect(left: number, top: number, width: number, height: number): Promise<void> {
    await this.press('r')
    const canvas = await this.canvas.boundingBox()
    if (!canvas) throw new Error('Figma shows no canvas')
    const { mouse } = this.page
    const [x, y] = [canvas.x + left, canvas.y + top]
    await mouse.move(x, y)
    await mouse.down()
    await mouse.move(x + width, y + height, { steps: 10 })
    await mouse.up()
    await this.waitForRender()
  }

  /** Deletes everything on the page. */
  async deleteSelection(): Promise<void> {
    await this.press('Meta+a')
    await this.press('Backspace')
  }

  private async press(key: string): Promise<void> {
    await this.page.keyboard.press(key)
    await this.waitForRender()
  }
}
