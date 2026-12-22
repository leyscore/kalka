import { difference } from 'es-toolkit/array'
import sharp from 'sharp'

import { BRAND, type BrandTarget, TARGETS } from './config.ts'
import type { Icons } from './icons.ts'

const ICO_SIZES = [16, 32, 48]
const HEADER = 6
const ENTRY = 16

const pixelsOf = (png: Buffer) =>
  sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

/** The sizes of the images in an ICO file, or nothing when the file is broken. */
export function icoSizes(ico: Buffer): number[] | undefined {
  const isIcon = ico.length >= HEADER && ico.readUInt16LE(0) === 0 && ico.readUInt16LE(2) === 1
  if (!isIcon) return undefined
  const count = ico.readUInt16LE(4)
  const images = HEADER + count * ENTRY
  if (count === 0 || ico.length < images) return undefined
  const sizes: number[] = []
  for (let entry = HEADER; entry < images; entry += ENTRY) {
    // A byte holds the side, and 0 stands for 256.
    const [width, height] = [ico[entry] || 256, ico[entry + 1] || 256]
    const length = ico.readUInt32LE(entry + 8)
    const start = ico.readUInt32LE(entry + 12)
    const isInside = length > 0 && start >= images && start + length <= ico.length
    if (width !== height || !isInside) return undefined
    sizes.push(width)
  }
  return sizes
}

/** An icon that a platform crops must fill its square, with the K in the circle that stays. */
export async function maskableProblem(png: Buffer): Promise<string | undefined> {
  const { data, info } = await pixelsOf(png)
  const blue = Buffer.from(BRAND.blue.slice(1), 'hex')
  const center = info.width / 2
  let farthest = 0
  for (let pixel = 0; pixel < info.width * info.height; pixel++) {
    const [r, g, b, a] = data.subarray(pixel * 4, pixel * 4 + 4)
    if (a !== 255) return 'must be opaque'
    const isMark = Math.abs(r - blue[0]) + Math.abs(g - blue[1]) + Math.abs(b - blue[2]) >= 30
    if (!isMark) continue
    const [x, y] = [pixel % info.width, Math.floor(pixel / info.width)]
    farthest = Math.max(farthest, Math.hypot(x + 0.5 - center, y + 0.5 - center))
  }
  if (farthest === 0) return 'has no mark'
  return farthest > info.width * 0.4 ? 'has its mark out of the safe circle' : undefined
}

/** iOS rounds the corners: an icon that has its own would show black behind them. */
async function touchProblem(png: Buffer): Promise<string | undefined> {
  const { data } = await pixelsOf(png)
  for (let alpha = 3; alpha < data.length; alpha += 4)
    if (data[alpha] !== 255) return 'must be opaque'
  const corner = `#${data.toString('hex', 0, 3).toUpperCase()}`
  return corner === BRAND.blue ? undefined : `has a corner in ${corner}, not in ${BRAND.blue}`
}

async function pngProblem(png: Buffer, side: number): Promise<string | undefined> {
  const { format, width, height } = await sharp(png).metadata()
  const isExpected = format === 'png' && width === side && height === side
  return isExpected ? undefined : `is ${width}×${height} ${format}, not ${side}×${side} png`
}

const EXTRA: Record<string, (png: Buffer) => Promise<string | undefined>> = {
  'apple-touch-icon.png': touchProblem,
  'brand/pwa-maskable-512.png': maskableProblem
}

/** What is wrong with the icons of a target. */
export async function iconProblems(icons: Icons, target: BrandTarget): Promise<string[]> {
  const problems = Object.entries(TARGETS[target].icons).map(async ([file, format]) => {
    const icon = icons.get(file)
    if (!icon?.length) return `${file} is missing`
    if (format === 'svg') return undefined
    if (format === 'ico') {
      const missing = difference(ICO_SIZES, icoSizes(icon) ?? [])
      return missing.length > 0 ? `${file} has no image of ${missing.join(', ')} px` : undefined
    }
    const problem = (await pngProblem(icon, format)) ?? (await EXTRA[file]?.(icon))
    return problem && `${file} ${problem}`
  })
  return (await Promise.all(problems)).filter((problem) => problem !== undefined)
}
