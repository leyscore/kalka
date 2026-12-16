import { DesignTokens } from '@kalka/dom-css/export'
import {
  findArtboardTweaks,
  tweakTargetValue,
  type SceneGraph,
  type TweakKind
} from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

/**
 * The CSS custom properties one slider sets at a position, named as the canvas and HTML export
 * name them, such as `{ '--spacing-24': '28.8px' }`. A page that shows the design outside the
 * editor, such as a shared prototype, applies them to restyle it as the slider does.
 */
export function tweakCSSValues(
  graph: SceneGraph,
  artboardId: string,
  kind: TweakKind,
  value: number
): Record<string, string> {
  const found = findArtboardTweaks(graph, artboardId)
  const control = found?.tweaks.controls.find((candidate) => candidate.kind === kind)
  if (!control) return {}
  const names = new DesignTokens(graph).names
  const css: Record<string, string> = {}
  for (const target of control.targets) {
    const name = names.get(target.variableId)
    if (!name) continue
    const resolved = tweakTargetValue(kind, target.base, value)
    css[`--${name}`] = typeof resolved === 'number' ? `${resolved}px` : colorToCSS(resolved)
  }
  return css
}
