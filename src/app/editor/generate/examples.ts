import { dataURLOf, decoded, isSeeThrough, sheetOf } from '@/app/editor/drawing-services/pixels'

import type { ExampleImage } from './dialog'

/** Every model that starts from images takes this many. */
export const MOST_EXAMPLES = 4

/** Models look at images no larger than this, so more would only take longer to send. */
const LONGEST_SIDE = 1536

/** An image file made ready to be sent as an example. */
export async function exampleOf(bytes: Uint8Array, name: string): Promise<ExampleImage> {
  const picture = await decoded(bytes)
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height))
  const sheet = sheetOf({
    width: Math.max(1, picture.width * scale),
    height: Math.max(1, picture.height * scale)
  })
  const { width, height } = sheet.canvas
  sheet.drawImage(picture, 0, 0, width, height)
  const url = await dataURLOf(sheet, isSeeThrough(picture))
  return { id: crypto.randomUUID(), name, url, width, height }
}
