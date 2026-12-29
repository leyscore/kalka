import type { Locator, Page } from '@playwright/test'

import type { Fill, Stroke } from '@kalka/scene-graph'

import { expect } from '#tests/e2e/fixtures'

import type { CanvasHelper } from './canvas'
import { editorStore } from './editor/store'
import { propertyItems, propertySection } from './properties'
import { getSelectedNode } from './store'

export type ColorFormat = 'Hex' | 'RGB' | 'HSL' | 'HSB' | 'OkHCL'
/** The sliders, by the end of their test ids. */
export type ColorChannel =
  | 'hue'
  | 'alpha'
  | 'hsl-s'
  | 'hsl-l'
  | 'hsb-s'
  | 'hsb-b'
  | 'okhcl-c'
  | 'okhcl-l'

/** The picker of the selected layer's first fill or stroke, driven as a person uses it. */
export class PaintPicker {
  readonly swatch: Locator
  readonly popover: Locator
  private readonly page: Page

  constructor(
    private readonly canvas: CanvasHelper,
    private readonly list: 'fills' | 'strokes'
  ) {
    this.page = canvas.page
    const name = list === 'fills' ? 'Fill' : 'Stroke'
    const row = propertyItems(this.page, list).first()
    this.swatch = row.getByRole('button', { name, exact: true })
    this.popover = this.page.locator('[data-picker-content]')
  }

  async open() {
    await this.swatch.click()
    await expect(this.popover).toBeVisible()
  }

  /** The tab of a kind of paint. */
  kind(kind: 'solid' | 'gradient'): Locator {
    return this.page.getByTestId(`fill-picker-tab-${kind}`)
  }

  async chooseFormat(format: ColorFormat) {
    await this.page.getByTestId('color-format-select').click()
    await this.page.getByRole('option', { name: format, exact: true }).click()
  }

  /** Clicks a slider's track, at a share of its width. */
  async pick(channel: ColorChannel, share: number) {
    const { track, width, height } = await this.track(channel)
    await track.click({ position: { x: width * share, y: height / 2 } })
    await this.canvas.waitForRender()
  }

  /** Drags across a slider's track from its start, to a share of its width. */
  async drag(channel: ColorChannel, share: number) {
    const { x, y, width, height } = await this.track(channel)
    const { mouse } = this.page
    await mouse.move(x + 2, y + height / 2)
    await mouse.down()
    await mouse.move(x + width * share, y + height / 2, { steps: 8 })
    await mouse.up()
    await this.canvas.waitForRender()
  }

  private async track(channel: ColorChannel) {
    const slider = this.page.getByTestId(`color-slider-${channel}`)
    const track = slider.locator(':scope > [data-orientation="horizontal"]')
    const box = await track.boundingBox()
    if (!box) throw new Error(`The ${channel} slider is not on screen`)
    return { track, ...box }
  }

  /** The paint on the layer, as the document has it. */
  async paint(): Promise<Fill | Stroke> {
    const layer = await getSelectedNode(this.page)
    const paint = layer?.[this.list].at(0)
    if (!paint) throw new Error(`The selected layer has no ${this.list}`)
    return paint
  }

  /** The paint's color, whatever its opacity. */
  async rgb() {
    const { r, g, b } = (await this.paint()).color
    return { r, g, b }
  }

  /** Runs a step that should give the paint another color. */
  async expectNewColor(step: () => Promise<void>) {
    const before = await this.rgb()
    await step()
    expect(await this.rgb()).not.toEqual(before)
  }
}

/** Draws a rectangle, selected, on a page of its own, with no picker left open over it. */
export async function drawPainted(canvas: CanvasHelper, { stroke = false } = {}) {
  await canvas.pressKey('Escape')
  // A field that a test typed in would take the keys that clear the canvas.
  await canvas.page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await canvas.clearCanvas()
  await canvas.drawRect(120, 120, 180, 120)
  if (!stroke) return
  await propertySection(canvas.page, 'Stroke').getByRole('button', { name: 'Add stroke' }).click()
  await canvas.waitForRender()
}

/** Selects the demo's Card component, on whichever page the demo keeps it. */
export async function selectDemoCard(canvas: CanvasHelper, strokes?: Stroke[]) {
  const store = await editorStore(canvas.page)
  await store.evaluate(async (document, added) => {
    const { graph, state } = document
    const cards = [...graph.getAllNodes()].filter(({ name }) => name === 'Card')
    const card = cards.find(({ type }) => type === 'COMPONENT') ?? cards.at(0)
    if (!card) throw new Error('The demo has no Card')
    const page = graph.getPages().find(({ id }) => graph.isDescendant(card.id, id))
    if (page && page.id !== state.currentPageId) await document.switchPage(page.id)
    if (added) document.updateNodeWithUndo(card.id, { strokes: added }, 'Add stroke')
    document.select([card.id])
  }, strokes)
  await canvas.waitForRender()
  const panel = canvas.page.getByTestId('design-panel-single')
  await expect(panel.getByRole('heading', { name: 'Card' })).toBeVisible()
}
