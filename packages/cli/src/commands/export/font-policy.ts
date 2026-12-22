import { prepareGraphFonts } from '@kalka/core/text'
import type { SceneGraph } from '@kalka/scene-graph'

import { fail } from '#cli/format'
import { stop } from '#cli/output'

/** What to do about a font that the export has to draw with another. */
export const FONT_POLICIES = new Set(['warn', 'strict', 'allow'])

/** The formats whose text is drawn here, with the fonts of this computer. */
const DRAWN_FORMATS = new Set(['PNG', 'JPG', 'WEBP', 'PDF'])

/** What is exported: a layer, a page, or everything. */
export type ExportTarget =
  | { scope: 'node'; nodeId: string }
  | { scope: 'page'; pageId: string }
  | { scope: 'document' }

interface DrawnContent {
  graph: SceneGraph
  target: ExportTarget
  format: string
}

/** The layers that `target` draws, with all those inside them. */
export function drawnLayers(graph: SceneGraph, target: ExportTarget): string[] {
  if (target.scope === 'node') return [target.nodeId]
  return target.scope === 'page' ? [target.pageId] : graph.getPages().map(({ id }) => id)
}

/** Warns about the fonts that the content uses and this computer lacks, or refuses to export. */
export async function applyFontPolicy(
  policy: string,
  { graph, target, format }: DrawnContent
): Promise<void> {
  if (policy === 'allow' || !DRAWN_FORMATS.has(format)) return
  const { faithful, issues } = await prepareGraphFonts(graph, drawnLayers(graph, target))
  if (faithful) return
  const faces = issues.map(({ family, style }) => `${family} ${style}`)
  const message = `Font substitution: ${faces.join(', ')}`
  if (policy === 'strict') stop(message)
  console.error(fail(message))
}
