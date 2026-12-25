import { converter } from 'culori'

const toOKLCH = converter('oklch')

/** The picture is read this small: a folder needs its main color, not its details. */
const SIDE = 24
/** Hues within this many degrees count as one color. */
const HUE_STEP = 30
/** Below this a pixel is a grey, a black or a white, which has no hue worth reading. */
const GREY = 0.04
/** A folder stays paper: its color never gets stronger than this. */
const STRONGEST = 0.085

interface Hue {
  weight: number
  /** The hues of the group, summed as a direction so that 350° and 10° meet at 0°. */
  x: number
  y: number
}

/** The chroma and hue of the color a picture shows most, or `null` for one without colors. */
export function mainTint(pixels: Uint8ClampedArray): string | null {
  const hues = new Map<number, Hue>()
  let total = 0
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    const [r, g, b] = pixels.subarray(at, at + 3)
    const { c, h = 0 } = toOKLCH({ mode: 'rgb', r: r / 255, g: g / 255, b: b / 255 })
    if (c < GREY) continue
    const step = Math.floor(h / HUE_STEP)
    const hue = hues.get(step) ?? { weight: 0, x: 0, y: 0 }
    const angle = (h * Math.PI) / 180
    hue.weight += c
    hue.x += Math.cos(angle) * c
    hue.y += Math.sin(angle) * c
    hues.set(step, hue)
    total += c
  }
  const main = [...hues.values()].sort((a, b) => b.weight - a.weight).at(0)
  if (!main) return null
  // A few colored pixels on a grey page tint its folder a little, a colored page tints it fully.
  const chroma = Math.min(STRONGEST, (total / (pixels.length / 4)) * 1.6)
  const angle = ((Math.atan2(main.y, main.x) * 180) / Math.PI + 360) % 360
  return `${chroma.toFixed(3)} ${Math.round(angle)}`
}

/** The tint of a folder, read from the picture of its design once that has loaded. */
export function tintOf(picture: HTMLImageElement): string | null {
  const canvas = document.createElement('canvas')
  canvas.width = SIDE
  canvas.height = SIDE
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(picture, 0, 0, SIDE, SIDE)
  return mainTint(context.getImageData(0, 0, SIDE, SIDE).data)
}
