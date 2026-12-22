import { prepareGraphFonts } from '@kalka/core/text'
import type { SceneGraph } from '@kalka/scene-graph'

import { fail } from '#cli/format'
import { stop } from '#cli/output'

/** What to do about a font that the export has to draw with another. */
export const FONT_POLICIES = new Set(['warn', 'strict', 'allow'])

/** The formats whose text is drawn here, with the fonts of this computer. */
const DRAWN_FORMATS = new Set(['PNG', 'JPG', 'WEBP', 'PDF'])

/** Warns about the fonts that `roots` use and this computer lacks, or refuses to export. */
export async function applyExportFontPolicy(
  graph: SceneGraph,
  roots: string[],
  format: string,
  policy: string
): Promise<void> {
  if (policy === 'allow' || !DRAWN_FORMATS.has(format)) return
  const { faithful, issues } = await prepareGraphFonts(graph, roots)
  if (faithful) return
  const faces = issues.map(({ family, style }) => `${family} ${style}`)
  const message = `Font substitution: ${faces.join(', ')}`
  if (policy === 'strict') stop(message)
  console.error(fail(message))
}

/** The layers whose fonts an export draws with: a layer, a page, or every page. */
export function exportFontRoots(
  nodeId: string | undefined,
  pageId: string,
  pageIds: string[],
  wholeDocument: boolean
): string[] {
  if (nodeId) return [nodeId]
  return wholeDocument ? pageIds : [pageId]
}
