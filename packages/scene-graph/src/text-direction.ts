import type { LayoutDirection, SceneNode, TextDirection } from './types'

type Direction = Exclude<TextDirection, 'AUTO'>

/** The first letter that belongs to a script with a direction, in `rtl` when it reads leftwards. */
const DIRECTED_LETTER =
  /(?<rtl>[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}])|[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u

/** The way a text reads, after its first letter; digits and signs alone read rightwards. */
export function detectTextDirection(text: string): Direction {
  return DIRECTED_LETTER.exec(text)?.groups?.rtl ? 'RTL' : 'LTR'
}

export function resolveTextDirection(chosen: TextDirection, text: string): Direction {
  return chosen === 'AUTO' ? detectTextDirection(text) : chosen
}

export function resolveNodeTextDirection(node: Pick<SceneNode, 'textDirection' | 'text'>) {
  return resolveTextDirection(node.textDirection, node.text)
}

/** The way a frame lays its layers out: its own, or that of the frame around it. */
export function resolveNodeLayoutDirection(
  { layoutDirection = 'AUTO' }: { layoutDirection?: LayoutDirection },
  inherited: Direction = 'LTR'
): Direction {
  return layoutDirection === 'AUTO' ? inherited : layoutDirection
}
