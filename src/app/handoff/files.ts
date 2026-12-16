import { renderNodesToHTML } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

import { handoffMarkdown, type HandoffLabels } from './markdown'
import { projectMemorySection } from './memory'
import type { HandoffSummary } from './summary'

/** The folder a handoff is written to, beside the design: the page first, then each screen. */
export const HANDOFF_DIR = 'handoff'
export const HANDOFF_PAGE = 'README.md'

export interface HandoffFile {
  /** Relative to the folder that holds the handoff folder. */
  path: string
  content: string | Uint8Array
}

/**
 * The handoff's files: its page, and each screen as the standalone HTML Kalka exports, its
 * images and fonts as files beside it, so a developer opens a screen in a browser as designed.
 */
export async function handoffFiles(
  graph: SceneGraph,
  documentName: string,
  summary: HandoffSummary,
  labels: HandoffLabels
): Promise<HandoffFile[]> {
  const files: HandoffFile[] = [
    {
      path: `${HANDOFF_DIR}/${HANDOFF_PAGE}`,
      content: handoffMarkdown(documentName, summary, labels, projectMemorySection(graph))
    }
  ]
  for (const screen of summary.screens) {
    const name = screen.file.split('/').pop() ?? screen.file
    const folder = screen.file.split('/').slice(0, -1).join('/')
    const { html, assets } = await renderNodesToHTML(
      graph,
      [screen.id],
      { html: 'standalone', assets: 'external', fonts: 'assets', pretty: true },
      name
    )
    files.push({ path: `${HANDOFF_DIR}/${screen.file}`, content: html })
    for (const asset of assets)
      files.push({ path: `${HANDOFF_DIR}/${folder}/${asset.path}`, content: asset.content })
  }
  return files
}
