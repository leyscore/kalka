import { expect } from '@playwright/test'

import type { Rect } from '@kalka/scene-graph/primitives'

import type { EditorSession } from './session'

/** What a picture may differ by from the one in the repository, in Playwright's words. */
interface Allowance {
  maxDiffPixels?: number
  maxDiffPixelRatio?: number
  threshold?: number
}

/** For lines and labels, where a shift of one pixel is a mistake. */
export const TO_THE_PIXEL: Allowance = { maxDiffPixelRatio: 0, threshold: 0 }

/** For shapes without text, which every computer draws alike: a lost corner is a mistake. */
export const SHAPES_ONLY: Allowance = { maxDiffPixels: 200, threshold: 0.1 }

/** Compares the canvas, from its top left corner, with the picture of that name. */
export async function expectPicture(
  editor: EditorSession,
  name: string,
  allowance: Allowance = {},
  size: [width: number, height: number] = [900, 700]
): Promise<void> {
  const shown = await editor.canvas.screenshotCanvasRegion(...size)
  expect(shown).toMatchSnapshot(`${name}.png`, allowance)
}

/** Compares a part of the window with the picture of that name. */
export async function expectClip(
  { page, canvas }: EditorSession,
  name: string,
  clip: Rect
): Promise<void> {
  await canvas.waitForRender()
  expect(await page.screenshot({ clip })).toMatchSnapshot(`${name}.png`)
}

/** Adds an image to the document and returns the hash that paints name it by. */
export function storeImage(editor: EditorSession, bytes: Uint8Array): Promise<string> {
  return editor.page.evaluate((file) => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No open document')
    return store.storeImage(file)
  }, bytes)
}

/** A rectangle of one color in a drawn image. */
type Patch = [color: string, x: number, y: number, width: number, height: number]

type DropFirst<List extends unknown[]> = List extends [unknown, ...infer Rest] ? Rest : never

/** An image made of colored patches, later ones on top, with a border when it has a color. */
export function drawPatchwork(
  { page }: EditorSession,
  [width, height]: [width: number, height: number],
  patches: Patch[],
  border?: string
): Promise<Uint8Array> {
  return page.evaluate(
    async ({ width, height, patches, border }) => {
      const sheet = new OffscreenCanvas(width, height)
      const ink = sheet.getContext('2d')
      if (!ink) throw new Error('No 2D canvas')
      for (const [color, ...patch] of patches) {
        ink.fillStyle = color
        ink.fillRect(...patch)
      }
      if (border) {
        ink.strokeStyle = border
        ink.lineWidth = 3
        ink.strokeRect(1.5, 1.5, width - 3, height - 3)
      }
      const file = await sheet.convertToBlob({ type: 'image/png' })
      return new Uint8Array(await file.arrayBuffer())
    },
    { width, height, patches, border }
  )
}

/** Adds such an image to the document, and returns its hash. */
export async function storePatchwork(
  editor: EditorSession,
  ...drawing: DropFirst<Parameters<typeof drawPatchwork>>
): Promise<string> {
  return storeImage(editor, await drawPatchwork(editor, ...drawing))
}
