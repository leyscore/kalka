import { convertFills, fillToKiwiPaint } from '@kalka/fig/node-change'
import type { Fill, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { copyFills } from '@kalka/scene-graph/copy'
import type { Color } from '@kalka/scene-graph/primitives'

import { CANVAS_BG_COLOR, PAGE_DEFAULT_BACKGROUNDS, type InterfaceTheme } from '#core/constants'

// A page keeps its background as its file does: the paints, and the color older files have alone.
const storedOn = ({ source }: SceneNode) => source.fig.rawNodeFields

const plain = (color: Color): Fill => ({
  type: 'SOLID',
  color: { ...color },
  opacity: 1,
  visible: true,
  blendMode: 'NORMAL'
})

const CHANNELS = ['r', 'g', 'b', 'a'] as const

const isColor = (value: unknown): value is Color =>
  typeof value === 'object' &&
  value !== null &&
  CHANNELS.every((channel) => typeof Reflect.get(value, channel) === 'number')

/** Whether a page stores a background of its own, as one opened from a file does. */
export function hasStoredBackground(page: SceneNode): boolean {
  const { backgroundPaints, backgroundColor } = storedOn(page)
  return backgroundPaints !== undefined || backgroundColor !== undefined
}

export function getPageBackgrounds(page: SceneNode): readonly Fill[] {
  const { backgroundPaints: paints, backgroundColor: color } = storedOn(page)
  if (!Array.isArray(paints))
    return Object.freeze([plain(isColor(color) ? color : CANVAS_BG_COLOR)])
  const fills = convertFills(paints as Parameters<typeof convertFills>[0])
  return Object.freeze(copyFills(fills))
}

/** The one color the editor shows behind a page: that of its visible plain paint. */
export function getPageColor(page: SceneNode | undefined): Color {
  const paints = page ? getPageBackgrounds(page) : []
  const shown = paints.find(({ type, visible }) => visible && type === 'SOLID')
  if (!shown) return { ...CANVAS_BG_COLOR }
  return { ...shown.color, a: shown.color.a * shown.opacity }
}

export function setPageBackgrounds(
  scene: SceneGraph,
  page: SceneNode,
  paints: readonly Fill[]
): void {
  if (page.type !== 'CANVAS') throw new Error('backgrounds is only supported on pages')
  const [paint, ...more] = paints
  if (more.length > 0 || paints.some(({ type }) => type !== 'SOLID')) {
    throw new Error('Page backgrounds currently support at most one solid paint')
  }
  const source = structuredClone(page.source)
  Object.assign(source.fig.rawNodeFields, {
    backgroundPaints: paints.map((fill) => fillToKiwiPaint(fill)),
    ...(paints.length > 0 && { backgroundColor: { ...paint.color } })
  })
  scene.updateNode(page.id, { source })
}

/** Gives a new page Figma's background for the interface theme it is made in. */
export function setDefaultPageBackground(
  scene: SceneGraph,
  page: SceneNode,
  theme: InterfaceTheme = 'light'
): void {
  setPageBackgrounds(scene, page, [plain(PAGE_DEFAULT_BACKGROUNDS[theme])])
}
