import { DesignTokens } from '@kalka/dom-css/export'
import {
  composedTweakValue,
  findArtboardTweaks,
  type SceneGraph,
  type TweakKind
} from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

/**
 * The CSS custom properties one tweak sets at a position, the other tweaks staying where they
 * are, named as the canvas and HTML export name them, such as `{ '--spacing-24': '28.8px' }`.
 * Swatches, switches and choices take the index of the option. A page that shows the design
 * outside the editor, such as a shared prototype, applies them to restyle it as the tweak does.
 */
export function tweakCSSValues(
  graph: SceneGraph,
  artboardId: string,
  kind: TweakKind,
  value: number
): Record<string, string> {
  const found = findArtboardTweaks(graph, artboardId)
  const control = found?.tweaks.controls.find((candidate) => candidate.kind === kind)
  if (!found || !control) return {}
  const controls = found.tweaks.controls.map((candidate) =>
    candidate.kind === kind ? { ...candidate, value, hidden: undefined } : candidate
  )
  const names = new DesignTokens(graph).names
  const css: Record<string, string> = {}
  for (const target of control.targets) {
    const name = names.get(target.variableId)
    const resolved = composedTweakValue(controls, target.variableId)
    if (!name || resolved === undefined) continue
    if (typeof resolved === 'number') css[`--${name}`] = `${resolved}px`
    else if (typeof resolved === 'string') css[`--${name}`] = JSON.stringify(resolved)
    else css[`--${name}`] = colorToCSS(resolved)
  }
  return css
}
