import type { Path } from 'canvaskit-wasm'

import type { OutlineCommand } from '@kalka/fig/node-change'
import type { SceneNode } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer'
import { textNodeToOutlineLayout } from '#core/text/outlines'

/** The Skia commands for a glyph drawn at (`dx`, `dy`), one after another as Skia reads them. */
function placedCommands(
  { MOVE_VERB, LINE_VERB, QUAD_VERB, CUBIC_VERB, CLOSE_VERB }: SkiaRenderer['ck'],
  commands: readonly OutlineCommand[],
  dx: number,
  dy: number
): number[] {
  const verbs: Partial<Record<string, number>> = {
    M: MOVE_VERB,
    L: LINE_VERB,
    Q: QUAD_VERB,
    C: CUBIC_VERB,
    Z: CLOSE_VERB
  }
  return commands.flatMap(({ type, x1, y1, x2, y2, x, y }) => {
    const verb = verbs[type]
    if (verb === undefined) return []
    const points = [
      [x1, y1],
      [x2, y2],
      [x, y]
    ].flatMap(([px, py]) => (px === undefined || py === undefined ? [] : [px + dx, py + dy]))
    return [verb, ...points]
  })
}

/** A layer's text as the outlines of its letters, or null when its fonts cannot give them. */
export function textNodeToOutlinePath(r: SkiaRenderer, node: SceneNode): Path | null {
  const layout = textNodeToOutlineLayout(node, r.interVersion)
  if (!layout) return null
  const commands = layout.glyphs.flatMap((glyph) =>
    placedCommands(r.ck, glyph.commands, glyph.x, glyph.y)
  )
  // Text of nothing but spaces has a path too, an empty one.
  if (commands.length === 0) return new r.ck.PathBuilder().detachAndDelete()
  return r.ck.Path.MakeFromCmds(commands)
}
