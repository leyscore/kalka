import { test, type Locator, type Page } from '@playwright/test'

/** How long the editor may take to boot, on top of the spec's own budget. */
const BOOT_TIMEOUT = 30_000

/** The keys that pick a tool. */
const TOOL_KEYS = {
  select: 'v',
  frame: 'f',
  section: 's',
  rectangle: 'r',
  ellipse: 'o',
  text: 't',
  pen: 'p',
  hand: 'h'
} as const

/** A point of the canvas, or of the window, in CSS pixels. */
type Spot = [x: number, y: number]

/**
 * The canvas of an open editor, used as a person does: with the mouse, from the canvas's own
 * corner, and with the keyboard. What draws or edits waits until the canvas shows it.
 */
export class CanvasHelper {
  readonly canvas: Locator
  /** What the page threw or logged as an error since it opened, or since this was emptied. */
  readonly errors: string[] = []

  constructor(readonly page: Page) {
    this.canvas = page.getByTestId('canvas-area')
    page.on('pageerror', ({ message }) => this.errors.push(message))
    page.on('console', (entry) => {
      if (entry.type() === 'error') this.errors.push(entry.text())
    })
  }

  /** Fails with the errors of the page, once: the next call looks at newer ones. */
  assertNoErrors(): void {
    const errors = this.errors.splice(0)
    if (errors.length > 0) throw new Error(['The page has errors:', ...errors].join('\n'))
  }

  /**
   * Waits for the next frame once the canvas has settled: every artboard's document has loaded
   * (a layer added just before draws only when its new iframe has, and the projector fills it on
   * that load), and the layers an agent added have finished animating in.
   */
  async waitForRender() {
    // The frame that applies pending edits creates the iframes of new top-level layers.
    await this.page.evaluate(() => new Promise(requestAnimationFrame))
    await this.page.waitForFunction(() =>
      [...document.querySelectorAll<HTMLIFrameElement>('iframe[data-kalka-artboard]')].every(
        (frame) => {
          const doc = frame.contentDocument
          // Until its `srcdoc` loads, a new iframe holds an empty `about:blank` document.
          if (doc?.readyState !== 'complete' || !doc.querySelector('meta[http-equiv]')) return false
          // A design's own endless CSS animation never settles; a reveal ends.
          return doc
            .getAnimations()
            .every((animation) => animation.effect?.getComputedTiming().endTime === Infinity)
        }
      )
    )
    // The world is its own compositor layer only while the view moves; it draws as at rest once
    // that ends.
    await this.page.waitForFunction(() =>
      [...document.querySelectorAll<HTMLElement>('[data-kalka-world]')].every(
        (world) => world.style.willChange === ''
      )
    )
    await this.page.evaluate(() => new Promise(requestAnimationFrame))
  }

  /** Waits until a text layer's own element in its artboard is the focused text editor. */
  async waitForTextEditor() {
    await this.page.waitForFunction(() =>
      [...document.querySelectorAll<HTMLIFrameElement>('iframe[data-kalka-artboard]')].some(
        (frame) => frame.contentDocument?.activeElement?.getAttribute('contenteditable') === 'true'
      )
    )
  }

  /**
   * Waits for the editor to boot. The first page a fresh dev server serves compiles the whole app,
   * which on a CI runner takes longer than a spec's budget, so booting gets a budget of its own.
   */
  async waitForInit() {
    test.info().setTimeout(test.info().timeout + BOOT_TIMEOUT)
    await this.page
      .getByTestId('canvas-element')
      .and(this.page.locator('[data-ready="1"]'))
      .waitFor({ timeout: BOOT_TIMEOUT })
    await this.page
      .getByTestId('canvas-loading')
      .waitFor({ state: 'hidden', timeout: BOOT_TIMEOUT })
    await this.page.locator('#boot-splash').waitFor({ state: 'detached', timeout: BOOT_TIMEOUT })
    await this.useLightPage()
  }

  /**
   * Canvas specs draw on Figma's light page. Playwright runs the app in its dark theme, where a new
   * document starts on Figma's dark page, so a fresh document (one empty page on that exact
   * background) is switched back; any other document keeps its own. The switch is setup, not an
   * edit, so the document stays saved and closing it asks nothing.
   * `tests/e2e/pages/theme-background.spec.ts` covers the theme.
   */
  async useLightPage() {
    await this.page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      if (!store) return
      const [first, ...others] = store.graph.getPages()
      const { r, g, b } = store.state.pageColor
      const dark = [r, g, b].every((channel) => channel === 0x1e / 255)
      if (!dark || others.length > 0 || first.childIds.length > 0) return
      store.setPageColor({ r: 0.96, g: 0.96, b: 0.96, a: 1 })
      store.markDocumentSaved()
    })
  }

  screenshotCanvas() {
    return this.canvas.screenshot()
  }

  /** A picture of the canvas's top left part, with whatever floats over it. */
  async screenshotCanvasRegion(width = 900, height = 700) {
    const { x, y } = await this.box()
    const window = this.page.viewportSize()
    if (!window) throw new Error('The window has no size')
    const clip = {
      x,
      y,
      width: Math.min(width, window.width - x),
      height: Math.min(height, window.height - y)
    }
    return this.page.screenshot({ clip })
  }

  pressKey(key: string): Promise<void> {
    return this.page.keyboard.press(key)
  }

  selectTool(tool: keyof typeof TOOL_KEYS): Promise<void> {
    return this.pressKey(TOOL_KEYS[tool])
  }

  selectAll(): Promise<void> {
    return this.pressKey('ControlOrMeta+a')
  }

  deleteSelection(): Promise<void> {
    return this.edit('Backspace')
  }

  async clearCanvas(): Promise<void> {
    await this.selectAll()
    await this.deleteSelection()
  }

  duplicate(): Promise<void> {
    return this.edit('ControlOrMeta+d')
  }

  undo(): Promise<void> {
    return this.edit('ControlOrMeta+z')
  }

  redo(): Promise<void> {
    return this.edit('ControlOrMeta+Shift+z')
  }

  async click(x: number, y: number): Promise<void> {
    await this.page.mouse.click(...(await this.spot(x, y)))
  }

  async dblclick(x: number, y: number): Promise<void> {
    await this.page.mouse.dblclick(...(await this.spot(x, y)))
    await this.waitForRender()
  }

  async hover(x: number, y: number): Promise<void> {
    await this.page.mouse.move(...(await this.spot(x, y)))
    await this.waitForRender()
  }

  /** Drags without waiting for what it does, for specs that look at the canvas mid-way. */
  async drag(fromX: number, fromY: number, toX: number, toY: number, steps = 10): Promise<void> {
    await this.dragInWindow(await this.spot(fromX, fromY), await this.spot(toX, toY), steps)
  }

  async altDrag(...path: [...from: Spot, ...to: Spot]): Promise<void> {
    await this.page.keyboard.down('Alt')
    await this.drag(...path)
    await this.page.keyboard.up('Alt')
    await this.waitForRender()
  }

  /** Selects with a rectangle drawn from one point to another. */
  async marquee(...path: Parameters<CanvasHelper['drag']>): Promise<void> {
    await this.drag(...path)
    await this.waitForRender()
  }

  drawRect(...box: Box): Promise<void> {
    return this.draw('rectangle', box)
  }

  drawEllipse(...box: Box): Promise<void> {
    return this.draw('ellipse', box)
  }

  drawSection(...box: Box): Promise<void> {
    return this.draw('section', box)
  }

  /** Drags a number field sideways; `field` is the whole field, not the input inside it. */
  async dragNumberField(field: Locator, distance: number): Promise<void> {
    await field.scrollIntoViewIfNeeded()
    const { x, y, width, height } = await boxOf(field)
    const [centerX, centerY] = [x + width / 2, y + height / 2]
    await this.dragInWindow([centerX, centerY], [centerX + distance, centerY])
    await this.waitForRender()
  }

  private box() {
    return boxOf(this.canvas)
  }

  /** Where a point of the canvas is in the window. */
  private async spot(x: number, y: number): Promise<Spot> {
    const canvas = await this.box()
    return [canvas.x + x, canvas.y + y]
  }

  private async edit(shortcut: string): Promise<void> {
    await this.pressKey(shortcut)
    await this.waitForRender()
  }

  private async draw(tool: keyof typeof TOOL_KEYS, [x, y, width, height]: Box): Promise<void> {
    await this.selectTool(tool)
    await this.drag(x, y, x + width, y + height)
    await this.waitForRender()
  }

  private async dragInWindow(from: Spot, to: Spot, steps = 10): Promise<void> {
    const { mouse } = this.page
    await mouse.move(...from)
    await mouse.down()
    await mouse.move(...to, { steps })
    await mouse.up()
  }
}

type Box = [x: number, y: number, width: number, height: number]

async function boxOf(shown: Locator) {
  const box = await shown.boundingBox()
  if (!box) throw new Error('Nothing to point at: it is not on screen')
  return box
}
