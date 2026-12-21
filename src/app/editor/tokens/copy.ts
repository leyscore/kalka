import { uniq } from 'es-toolkit/array'

import type { TokenStylesheetFormat, TokenStylesheetIssue } from '@kalka/dom-css/export'
import type { SceneGraph } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import { copyPendingText } from '@/app/editor/clipboard/text'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/** What the "copied" notification calls each format. */
const COPIED_AS = {
  css: 'CSS',
  tailwind: 'Tailwind CSS'
} as const satisfies Record<TokenStylesheetFormat, string>

/** What was left out, by the name a designer knows: the variable's, or the mode's. */
function leftOutName(graph: SceneGraph, issue: TokenStylesheetIssue): string {
  const variable = graph.variables.get(issue.variableId ?? '')
  if (variable) return variable.name
  const collection = graph.variableCollections.get(issue.collectionId ?? '')
  const mode = collection?.modes.find(({ modeId }) => modeId === issue.modeId)
  return collection && mode ? `${collection.name}: ${mode.name}` : issue.message
}

/** The generator brings a CSS parser with it, so it loads the first time someone copies. */
async function writeStylesheet(graph: SceneGraph, format: TokenStylesheetFormat) {
  const { tokenStylesheet } = await import('@kalka/dom-css/export')
  return tokenStylesheet(graph, { format })
}

/**
 * Copies every variable of the document as a stylesheet, then names those CSS cannot hold. The
 * clipboard is asked at once, with the text still to come, while the click still allows it.
 */
export async function copyTokens(store: EditorStore, format: TokenStylesheetFormat): Promise<void> {
  const writing = writeStylesheet(store.graph, format)
  const text = writing.then(({ css }) => css || Promise.reject(new Error('Nothing to copy')))
  try {
    await copyPendingText(text, COPIED_AS[format])
  } catch (error) {
    // With nothing to copy the refusal is ours, and the names left out below say why.
    const { css } = await writing
    if (css) throw error
  }
  const { issues } = await writing
  const names = uniq(issues.map((issue) => leftOutName(store.graph, issue)))
  if (names.length > 0)
    toast.warning(notificationMessages.get().tokensLeftOut({ names: names.join(', ') }))
}
