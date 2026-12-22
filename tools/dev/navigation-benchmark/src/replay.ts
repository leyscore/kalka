import type { Page } from '@playwright/test'

import type { WheelSample } from './recording.ts'

/** `cdp` sends the wheel through the input of the browser, `dom` straight to the canvas. */
export const MODES = ['cdp', 'dom'] as const
export type Mode = (typeof MODES)[number]

/** Plays a gesture at the pace at which it was recorded. */
export async function replay(page: Page, wheel: WheelSample[], mode: Mode): Promise<void> {
  await (mode === 'dom' ? replayInPage(page, wheel) : replayAsInput(page, wheel))
}

/** The page keeps the pace by itself, so that nothing waits for messages of the browser. */
async function replayInPage(page: Page, wheel: WheelSample[]): Promise<void> {
  await page.locator('[data-test-id="canvas-element"]').evaluate(async (canvas, samples) => {
    const start = performance.now()
    for (const { timeMs, directionInvertedFromDevice: _, ...sample } of samples) {
      const early = start + timeMs - performance.now()
      if (early > 0)
        await new Promise((resolve) => {
          setTimeout(resolve, early)
        })
      canvas.dispatchEvent(new WheelEvent('wheel', { ...sample, bubbles: true }))
    }
  }, wheel)
}

/** Bits of the modifier keys in the protocol of Chromium. */
const modifiersOf = (sample: WheelSample) =>
  (sample.ctrlKey ? 2 : 0) + (sample.metaKey ? 4 : 0) + (sample.shiftKey ? 8 : 0)

async function replayAsInput(page: Page, wheel: WheelSample[]): Promise<void> {
  const session = await page.context().newCDPSession(page)
  try {
    const start = performance.now()
    const sent: Array<Promise<unknown>> = []
    for (const sample of wheel) {
      const early = start + sample.timeMs - performance.now()
      if (early > 0) await Bun.sleep(early)
      // An answer comes once the page handled the event: waiting for it would slow the gesture.
      const event = session.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: sample.clientX,
        y: sample.clientY,
        deltaX: sample.deltaX,
        deltaY: sample.deltaY,
        modifiers: modifiersOf(sample)
      })
      sent.push(event)
    }
    await Promise.all(sent)
  } finally {
    await session.detach()
  }
}
