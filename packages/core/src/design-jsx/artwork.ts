import type { SVGSource } from '@kalka/design-jsx'

import { extractPaths, extractPathsFromElements, scalePathInfos } from '#core/icons/svg'
import type { IconData } from '#core/icons/types'

/** The set that `<svg>` artwork says it is from, which no icon provider has. */
export const INLINE_SVG = 'svg'

const asText = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined

/** How much to scale artwork drawn in `viewBox` for it to be `size` wide and high. */
function scaleToFit(viewBox: string, size: number): [x: number, y: number] {
  const [, , width = 0, height = 0] = viewBox
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  return [width > 0 ? size / width : 1, height > 0 ? size / height : 1]
}

/** An `<svg>` in design JSX, made into the same paths as an icon. Null when it draws nothing. */
export function inlineSVG({ body, elements, props }: SVGSource, size: number): IconData | null {
  // Its shapes come as markup in `body` or as elements inside it.
  const inBody = body.trim() === '' ? [] : extractPaths(body)
  const paths = inBody.length > 0 ? inBody : extractPathsFromElements(elements, props)
  if (paths.length === 0) return null
  return {
    prefix: INLINE_SVG,
    name: asText(props.name) ?? 'custom',
    width: size,
    height: size,
    paths: scalePathInfos(paths, ...scaleToFit(asText(props.viewBox) ?? '', size))
  }
}
