import { canvasLabelForeground, resolveFillColor } from '@kalka/core/canvas'
import type { Editor } from '@kalka/core/editor'
import type { Color, SceneNode } from '@kalka/scene-graph'
import type { CanvasLabelKind } from '@kalka/vue'

import { canvasBackgroundColor } from '@/app/editor/canvas/background'

interface CanvasLabelPresentation {
  background: Color
  foreground: 'dark' | 'light'
}

/** What a section without a fill shows behind its title. */
const PLAIN_SECTION: Color = { r: 0.37, g: 0.37, b: 0.37, a: 1 }

/** The section's own fill, as the canvas draws it; behind the DOM scene that is in sRGB. */
function sectionColor({ renderer, graph }: Editor, section: SceneNode): Color {
  const fill = section.fills.at(0)
  if (!fill?.visible) return PLAIN_SECTION
  return (
    renderer?.resolveFillColor(fill, 0, section, graph) ??
    resolveFillColor(fill, 0, section, graph, 'srgb')
  )
}

/** Figma renames a frame or component in a white field, and a section on its own fill. */
export function canvasLabelPresentation(
  editor: Editor,
  node: SceneNode,
  kind: CanvasLabelKind
): CanvasLabelPresentation {
  if (kind !== 'section-title')
    return { background: { r: 1, g: 1, b: 1, a: 1 }, foreground: 'dark' }
  const background = sectionColor(editor, node)
  const behind = canvasBackgroundColor(editor.state.pageColor)
  const text = canvasLabelForeground(background, behind)
  return { background, foreground: text.r === 0 ? 'dark' : 'light' }
}
