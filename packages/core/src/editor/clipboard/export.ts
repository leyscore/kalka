import { selectionToJSX } from '@kalka/design-jsx'

import type { EditorContext } from '#core/editor/types'
import { renderNodesToSVG } from '#core/io/formats/svg'

/** Copy as: layers in the languages other apps read. */
export const createClipboardExportActions = (ctx: EditorContext) => ({
  copySelectionAsText: (ids: string[]) =>
    ids.map((id) => ctx.graph.getNode(id)?.name ?? id).join('\n'),
  /** Of the whole page when there are no layers. */
  copySelectionAsSVG: ([...ids]: string[]) => {
    if (ids.length === 0) ids.push(...(ctx.graph.getNode(ctx.state.currentPageId)?.childIds ?? []))
    return renderNodesToSVG(ctx.graph, ids)
  },
  copySelectionAsJSX: (ids: string[]) => (ids.length > 0 ? selectionToJSX(ids, ctx.graph) : null)
})
