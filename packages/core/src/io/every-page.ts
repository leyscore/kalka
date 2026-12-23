import type { SceneGraph } from '@kalka/scene-graph'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'
import {
  isReaderPagePending,
  populateFigInternalPages,
  populateReaderExport
} from '#core/kiwi/fig/session/document-state'

/**
 * The document with all of its pages, which any file that is to hold the whole document starts
 * from. A `.fig` opens on one page and loads the others as they are shown; those still in the
 * file are read into a copy, so that saving does not load them into the editor. Without any, no
 * copy is needed.
 */
export async function withEveryPage(source: SceneGraph): Promise<SceneGraph> {
  populateFigInternalPages(source)
  if (!source.getPages(true).some(({ id }) => isReaderPagePending(source, id))) return source
  const whole = cloneSceneGraphForFigExport(source)
  await populateReaderExport(source, whole)
  return whole
}
