import { compact } from 'es-toolkit'
import * as v from 'valibot'

/**
 * A running reply as an editor window reports it, in words ready to show (see the renderer's
 * `src/app/ai/chat/progress/desktop.ts`): the main process never formats or translates.
 */
export interface AgentStatus {
  title: string
  detail: string
  clock: string
  tokens: string
  sections: string
  remaining: string
  short: string
  fraction: number | null
  soon: boolean
  menu: { open: string; float: string; unfloat: string; stop: string }
}

/** A string the page sent, cut short so a broken page cannot flood the menu bar. */
const shortText = (max: number) =>
  v.fallback(
    v.pipe(
      v.string(),
      v.transform((value) => value.slice(0, max))
    ),
    ''
  )
const line = shortText(200)
const figure = shortText(40)
const label = shortText(80)

const AgentStatusSchema = v.object({
  title: line,
  detail: line,
  clock: figure,
  tokens: figure,
  sections: line,
  remaining: line,
  short: figure,
  fraction: v.fallback(
    v.nullable(
      v.pipe(
        v.number(),
        v.finite(),
        v.transform((value) => Math.min(1, Math.max(0, value)))
      )
    ),
    null
  ),
  soon: v.fallback(v.boolean(), false),
  menu: v.object({ open: label, float: label, unfloat: label, stop: label })
})

/** Reads a status from the page, keeping only what is shown: anything else is dropped. */
export function readStatus(value: unknown): AgentStatus | null {
  const parsed = v.safeParse(AgentStatusSchema, value)
  return parsed.success ? parsed.output : null
}

/** The tooltip of the icon, one line per fact, where a menu bar title does not show. */
export function statusTooltip(status: AgentStatus): string {
  const head = compact([status.title, status.detail]).join(': ')
  const figures = compact([status.clock, status.tokens]).join('   ')
  const sections = compact([status.sections, status.remaining]).join(', ')
  return compact(['Kalka', head, sections, figures]).join('\n')
}

/** The lines atop the icon's menu, which say what the agent is on and how far it got. */
export function menuLines(status: AgentStatus): string[] {
  return compact([
    compact([status.title, status.detail]).join(': '),
    compact([status.clock, status.tokens]).join('   '),
    compact([status.sections, status.remaining]).join(', ')
  ])
}

/** Kalka's link blue, which reads on light and dark taskbars alike. */
const BLUE = { r: 0x5b, g: 0x7c, b: 0xf0 }
const BLACK = { r: 0, g: 0, b: 0 }
/** Samples per pixel along each axis, for smooth edges. */
const SUPERSAMPLE = 4
/** The icon's size in points, as menu bars and notification areas expect. */
export const TRAY_ICON_SIZE = 16

/**
 * Whether a point, from -1 to 1 on both axes, lies in the four-pointed star the chat's progress
 * shows: the curve √|x| + √|y| = 1 pinches it to points on the axes.
 */
export function inStar(x: number, y: number): boolean {
  return Math.sqrt(Math.abs(x)) + Math.sqrt(Math.abs(y)) <= 1
}

/** Raw BGRA pixels of the star, `size` pixels square; black for a macOS template, else blue. */
export function starPixels(size: number, template: boolean): Buffer {
  const pixels = Buffer.alloc(size * size * 4)
  const color = template ? BLACK : BLUE
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      let hits = 0
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const x = ((column + (sx + 0.5) / SUPERSAMPLE) / size) * 2 - 1
          const y = ((row + (sy + 0.5) / SUPERSAMPLE) / size) * 2 - 1
          // A little margin, so the points stop short of the edge.
          if (inStar(x * 1.08, y * 1.08)) hits++
        }
      }
      const offset = (row * size + column) * 4
      pixels[offset] = color.b
      pixels[offset + 1] = color.g
      pixels[offset + 2] = color.r
      pixels[offset + 3] = Math.round((hits / SUPERSAMPLE ** 2) * 255)
    }
  }
  return pixels
}
