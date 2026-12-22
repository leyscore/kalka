import { $ } from 'bun'

import { initCanvasKit } from '@kalka/core/io'

/** Measured and drawn by ImageMagick, whose `compare` exits with 1 when images differ. */
export async function imageSize(file: string): Promise<string> {
  return (await $`magick identify -format '%wx%h' ${file}`.quiet()).text().trim()
}

export function areaOf(size: string): number {
  const [width = 0, height = 0] = size.split('x').map(Number)
  return width * height
}

/** Pads or crops an image to a size without scaling it. */
export async function fitImage(file: string, size: string, output: string): Promise<void> {
  await $`magick ${file} -background none -gravity northwest -extent ${size} ${output}`.quiet()
}

/** How many pixels differ by more than `fuzz`. */
export async function differentPixels(a: string, b: string, fuzz: string): Promise<number> {
  const result = await $`magick compare -metric AE -fuzz ${fuzz} ${a} ${b} null:`.quiet().nothrow()
  return Number.parseFloat(result.stderr.toString()) || 0
}

/** Draws the pixels that differ in red, over the first image unless `alone`. */
export async function drawDifference(
  a: string,
  b: string,
  output: string,
  { fuzz = '0', alone = false } = {}
): Promise<void> {
  const rest = alone ? ['#FFFFFF33', '-compose', 'src'] : ['#FFFFFF22']
  await $`magick compare -fuzz ${fuzz} -highlight-color red -lowlight-color ${rest} ${a} ${b} ${output}`
    .quiet()
    .nothrow()
}

export type RGB = readonly [number, number, number]

/** Channel gaps a report counts pixels above. */
const LEVELS = [5, 10, 20, 40, 80] as const
type Level = (typeof LEVELS)[number]

export interface PixelDistance {
  /** The three channels' gaps, added, for the average pixel. */
  mean: number
  /** The percentage of pixels whose widest channel gap is above each level. */
  above: Record<Level, number>
}

/** Compares unpremultiplied RGBA pixels as they look on a plain background. */
export function pixelDistance(
  expected: Uint8Array,
  actual: Uint8Array,
  background: RGB
): PixelDistance {
  const total = expected.length / 4
  const above: Record<Level, number> = { 5: 0, 10: 0, 20: 0, 40: 0, 80: 0 }
  let sum = 0
  for (let pixel = 0; pixel < expected.length; pixel += 4) {
    const expectedAlpha = expected[pixel + 3] / 255
    const actualAlpha = actual[pixel + 3] / 255
    let widest = 0
    for (const [channel, behind] of background.entries()) {
      const shown = expected[pixel + channel] * expectedAlpha + behind * (1 - expectedAlpha)
      const other = actual[pixel + channel] * actualAlpha + behind * (1 - actualAlpha)
      const gap = Math.abs(shown - other)
      sum += gap
      widest = Math.max(widest, gap)
    }
    for (const level of LEVELS) if (widest > level) above[level]++
  }
  for (const level of LEVELS) above[level] = (above[level] / total) * 100
  return { mean: sum / total, above }
}

/** Compares the area two PNG files share. */
export async function compareFiles(
  expectedFile: string,
  actualFile: string,
  background: RGB
): Promise<PixelDistance> {
  const kit = await initCanvasKit()
  const images = await Promise.all(
    [expectedFile, actualFile].map(async (file) => {
      const image = kit.MakeImageFromEncoded(await Bun.file(file).bytes())
      if (!image) throw new Error(`${file} is not an image`)
      return image
    })
  )
  try {
    const area = {
      width: Math.min(...images.map((image) => image.width())),
      height: Math.min(...images.map((image) => image.height())),
      colorType: kit.ColorType.RGBA_8888,
      alphaType: kit.AlphaType.Unpremul,
      colorSpace: kit.ColorSpace.SRGB
    }
    const [expected, actual] = images.map((image) => {
      const pixels = image.readPixels(0, 0, area)
      if (!(pixels instanceof Uint8Array)) throw new Error('The image has no 8-bit pixels')
      return pixels
    })
    return pixelDistance(expected, actual, background)
  } finally {
    for (const image of images) image.delete()
  }
}
