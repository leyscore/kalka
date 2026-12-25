import { expect, test } from '@playwright/test'

import { place } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor('/?test&no-rulers')

/** The color at a point of the screen, as it is drawn. */
async function colorAt(x: number, y: number): Promise<number[]> {
  const shot = await editor.page.screenshot({ clip: { x, y, width: 1, height: 1 } })
  return editor.page.evaluate(
    async (bytes) => {
      const picture = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
      const context = new OffscreenCanvas(1, 1).getContext('2d')
      context?.drawImage(picture, 0, 0)
      return [...(context?.getImageData(0, 0, 1, 1).data ?? [])].slice(0, 3)
    },
    [...shot]
  )
}

test('the design loses its colors as for someone color-blind, until they are asked back', async () => {
  await editor.arrange([
    { type: 'RECTANGLE', name: 'Red', ...place(200, 200, 200, 200), fills: [solidPaint(1, 0, 0)] }
  ])
  const area = await editor.page.getByTestId('canvas-area').boundingBox()
  const middle = () => colorAt((area?.x ?? 0) + 300, (area?.y ?? 0) + 300)
  await expect.poll(middle).toEqual([255, 0, 0])

  const view = await openAppMenu(editor.page, 'View')
  await view.getByRole('menuitem', { name: 'Color blindness' }).click()
  await editor.page.getByRole('menuitemcheckbox', { name: 'No color (achromatopsia)' }).click()
  await editor.page.keyboard.press('Escape')
  const isGrey = async () => {
    const [red, green, blue] = await middle()
    return red < 200 && red === green && green === blue
  }
  await expect.poll(isGrey).toBe(true)

  const notice = editor.page.getByTestId('color-vision')
  await expect(notice).toContainText('No color')
  await notice.getByRole('button', { name: 'Show all colors' }).click()
  await expect.poll(middle).toEqual([255, 0, 0])
})
