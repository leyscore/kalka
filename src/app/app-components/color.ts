const COLOR = /^(?:#|(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)a?\()/i

let painter: OffscreenCanvasRenderingContext2D | null = null
const known = new Map<string, string>()

/** A color as the screen shows it, so that two ways to write it compare equal; null for no color. */
export function colorPixel(value: string): string | null {
  if (!COLOR.test(value)) return null
  const found = known.get(value)
  if (found) return found
  painter ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
  if (!painter) return null
  painter.clearRect(0, 0, 1, 1)
  painter.fillStyle = value
  painter.fillRect(0, 0, 1, 1)
  const pixel = painter.getImageData(0, 0, 1, 1).data.join(',')
  known.set(value, pixel)
  return pixel
}

/** A color as an author writes it: its hex, unless it lets some of what is behind it through. */
export function authoredColor(value: string): string {
  const [red, green, blue, alpha] = colorPixel(value)?.split(',').map(Number) ?? []
  if (alpha !== 255) return value
  return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, '0')).join('')}`
}
