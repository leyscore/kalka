import { expect, test, type Page } from '@playwright/test'

import type { Vector } from '@kalka/scene-graph/primitives'

import { openEditor, type EditorSession } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'

test.use({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 })

/** Where the frame starts, under a page full of text, and the farthest corner it is drawn to. */
const START = { x: 80, y: 520 }
const FAR = { x: 300, y: 660 }

/** The page's 80 short texts, in rows of eight, which a frame drawn below must not redraw. */
const swatches = Array.from({ length: 80 }, (_, index) => ({
  type: 'TEXT' as const,
  name: `Swatch ${index}`,
  x: 20 + (index % 8) * 100,
  y: 20 + Math.floor(index / 8) * 40,
  width: 96,
  height: 32,
  fontFamily: 'Inter',
  fontWeight: 400,
  fontSize: 12,
  text: `Swatch ${index}\nRegular text`
}))

class FrameInProgress {
  private constructor(
    readonly editor: EditorSession,
    private readonly store: Awaited<ReturnType<typeof editorStore>>,
    private readonly heard: Awaited<ReturnType<typeof listen>>
  ) {}

  static async on(page: Page) {
    const editor = await openEditor(page, '/?test&no-rulers&navigation-benchmark')
    await editor.arrange(swatches)
    const store = await editorStore(page)
    await settled(page)
    return new FrameInProgress(editor, store, await listen(page))
  }

  /** Takes the Frame tool and draws to each corner in turn, keeping the button down. */
  async draw(corners: Vector[], after: () => Promise<void>) {
    const { editor } = this
    await editor.press('f')
    const start = await editor.spot(START.x, START.y)
    await editor.page.mouse.move(start.x, start.y)
    await editor.page.mouse.down()
    const begun = await this.state()
    expect(begun.editing).toBe(true)
    for (const corner of corners) {
      const { x, y } = await editor.spot(corner.x, corner.y)
      await editor.page.mouse.move(x, y)
      await editor.canvas.waitForRender()
      await after()
    }
    return begun
  }

  state() {
    return this.store.evaluate((store) => ({
      id: store.getSelectedNodes()[0]?.id ?? '',
      version: store.state.sceneVersion,
      editing: store.isInteractiveEditing(),
      batching: store.undo.isBatching,
      canUndo: store.undo.canUndo
    }))
  }

  /** The size of a layer, or null when the document does not hold it. */
  sizeOf(id: string) {
    return this.store.evaluate(({ graph }, wanted) => {
      const found = graph.getNode(wanted)
      return found ? { width: found.width, height: found.height } : null
    }, id)
  }

  /** How many times a layer was written since the page opened. */
  writes() {
    return this.heard.evaluate(({ writes }) => writes)
  }

  /** The system takes the pointer away, as when a notification covers the window. */
  losePointer() {
    return this.heard.evaluate(({ canvas, pointerId }) =>
      canvas.dispatchEvent(
        new PointerEvent('pointercancel', { bubbles: true, pointerType: 'mouse', pointerId })
      )
    )
  }

  async release() {
    await this.editor.page.mouse.up()
    await settled(this.editor.page)
  }

  /** A small square of the canvas inside the frame, away from its edges. */
  async inside() {
    const { x, y } = await this.editor.spot(140, 560)
    return this.editor.page.screenshot({ clip: { x, y, width: 24, height: 24 } })
  }
}

const settled = (page: Page) =>
  page.evaluate(() => window.kalka?.test?.navigation?.waitForSettlement())

function listen(page: Page) {
  return page.evaluateHandle(() => {
    const canvas = document.querySelector('[data-test-id="canvas-element"]')
    const store = window.kalka?.getStore?.()
    if (!canvas || !store) throw new Error('The editor is not open')
    const heard = { canvas, writes: 0, pointerId: -1 }
    store.onEditorEvent('node:updated', () => {
      heard.writes += 1
    })
    canvas.addEventListener('pointerdown', (event) => {
      if (event instanceof PointerEvent) heard.pointerId = event.pointerId
    })
    return heard
  })
}

test('a frame shows as it is drawn and enters the document once, on release', async ({ page }) => {
  const frame = await FrameInProgress.on(page)
  const empty = await frame.inside()
  const written = async () => [(await frame.state()).version, await frame.writes()]

  let atStart: number[] | undefined
  const corners = [140, 180, 220, 260, FAR.x].map((x) => ({ x, y: FAR.y }))
  const { id } = await frame.draw(corners, async () => {
    atStart ??= await written()
    expect(await written()).toEqual(atStart)
  })
  expect((await frame.inside()).equals(empty)).toBe(false)

  await frame.release()
  expect(await frame.state()).toMatchObject({ id, editing: false, batching: false })
  const size = await frame.sizeOf(id)
  expect(size?.width).toBeGreaterThan(200)

  await frame.editor.press('Mod+z')
  await expect.poll(() => frame.sizeOf(id)).toBeNull()
  expect((await frame.state()).canUndo).toBe(false)
  await frame.editor.press('Mod+Shift+z')
  await expect.poll(() => frame.sizeOf(id)).toEqual(size)
  frame.editor.expectNoCrash()
})

for (const [how, cancel] of [
  ['Escape', (frame: FrameInProgress) => frame.editor.press('Escape')],
  ['losing the pointer', (frame: FrameInProgress) => frame.losePointer()]
] as const) {
  test(`${how} while a frame is drawn leaves the page as it was`, async ({ page }) => {
    const frame = await FrameInProgress.on(page)
    const empty = await frame.inside()
    const { id } = await frame.draw([FAR], async () => {
      await cancel(frame)
    })
    await frame.release()
    expect(await frame.sizeOf(id)).toBeNull()
    expect(await frame.state()).toMatchObject({ editing: false, batching: false })
    expect((await frame.inside()).equals(empty)).toBe(true)
    frame.editor.expectNoCrash()
  })
}
