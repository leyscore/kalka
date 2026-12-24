// What the root of a copy says besides its own styles: it stands alone, without the page around
// it that placed it, sized it and showed through it.
import { rootBox, unplaced, wholePage } from './declarations'

const TRANSPARENT_COLORS = new Set(['rgba(0, 0, 0, 0)', 'transparent'])

/** The red, green, blue and alpha of a computed `rgb()` or `rgba()` color. */
function channels(color: string): [number, number, number, number] | null {
  const parts = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(color)
  if (!parts) return null
  return [
    Number(parts[1]),
    Number(parts[2]),
    Number(parts[3]),
    parts[4] === undefined ? 1 : Number(parts[4])
  ]
}

/**
 * The color an element shows on the page: its own background over what is behind it. A copy
 * pasted elsewhere loses what was behind, so a translucent root keeps the color it looked.
 */
function shownBackground(own: string, behind: string | null): string | null {
  if (TRANSPARENT_COLORS.has(own)) return behind
  const top = channels(own)
  const under = behind ? channels(behind) : null
  if (!top || !under || top[3] >= 1) return null
  const mix = (index: number) =>
    Math.round((top[index] ?? 0) * top[3] + (under[index] ?? 0) * (1 - top[3]))
  return `#${[mix(0), mix(1), mix(2)].map((part) => part.toString(16).padStart(2, '0')).join('')}`
}

/** The colour behind an element: the first ancestor's background that is not transparent. */
function pageBackground(element: Element): string {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor
    if (!TRANSPARENT_COLORS.has(color)) return color
  }
  // A page that paints no background shows the browser's white.
  return '#FFFFFF'
}

interface RootOptions {
  /** Whether the copy is the whole page, from its `<body>`. */
  wholePage: boolean
  /** Whether the page's CSS sets the element's height, rather than its content. */
  tall: boolean
  /** A picture of what the page drew behind the element. */
  backdrop: string | null
}

/**
 * What the page drew behind the element, from the screen, under the element's own background.
 * Where that background only fills the letters, the color behind them needs a layer of its own.
 */
function backgroundLayers(
  { backgroundImage, backgroundClip }: CSSStyleDeclaration,
  behind: string | null,
  backdrop: string | null
): string[] {
  const inLetters = backgroundClip === 'text'
  const color = inLetters && behind ? `linear-gradient(${behind}, ${behind})` : null
  const under = backdrop ? `url("${backdrop}")` : color
  if (!under) return []
  const own = backgroundImage && backgroundImage !== 'none' ? [backgroundImage] : []
  const layered = (mine: string, last: string) => [...own.map(() => mine), last].join(', ')
  return [
    `background-image: ${[...own, under].join(', ')}`,
    `background-size: ${layered('auto', '100% 100%')}`,
    ...(inLetters ? [`background-clip: ${layered('text', 'border-box')}`] : [])
  ]
}

/** The page's root as its window shows it: as wide as the window and as tall as the page. */
function pageDeclarations(style: CSSStyleDeclaration, box: DOMRect): string[] {
  const { clientWidth: width, scrollHeight: height } = document.documentElement
  return wholePage(
    { width, height },
    { left: box.left + scrollX, right: box.right + scrollX },
    { left: Number.parseFloat(style.paddingLeft), right: Number.parseFloat(style.paddingRight) }
  )
}

/**
 * The declarations that follow the root's own: the width it had on the page, without the margins
 * around it, and the color that was behind a transparent one.
 */
export function rootDeclarations(element: Element, options: RootOptions): string[] {
  const style = getComputedStyle(element)
  const box = element.getBoundingClientRect()
  const behind = shownBackground(style.backgroundColor, pageBackground(element))
  return [
    ...rootBox(style, box, options.tall && !options.wholePage),
    'margin: 0',
    ...(behind ? [`background-color: ${behind}`] : []),
    ...unplaced(style.position),
    ...(options.wholePage ? pageDeclarations(style, box) : []),
    ...backgroundLayers(style, behind, options.backdrop)
  ]
}
