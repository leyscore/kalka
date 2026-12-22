import type { DerivedTextBuildContext } from '../derived-text/build'

/** What the `.fig` writer asks of the renderer: a text laid out as it draws it, if it can. */
export type FigNodeChangeExportRuntime = Pick<DerivedTextBuildContext, 'shapeText'>

export const EMPTY_EXPORT_RUNTIME: FigNodeChangeExportRuntime = {
  shapeText: () => null
}
