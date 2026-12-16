import {
  applyDesignSystem,
  type DesignSystemOptions,
  type DesignSystemResult
} from '#core/design-system/apply'
import { isEmptyPlan, planDesignSystem } from '#core/design-system/extract'
import { captureDocumentChange, pushDocumentChange } from '#core/editor/history/document-change'
import { computeAllLayouts } from '#core/layout'

import type { EditorContext } from './types'

export interface CreateDesignSystemOptions extends DesignSystemOptions {
  /** The system's name, which its variable collection and page title take. */
  name?: string
}

export function createDesignSystemActions(ctx: EditorContext) {
  /**
   * Reads a design system out of layers, such as an imported site's artboard, and makes it real:
   * variables, effect styles and components, the layers bound to them, and a page that shows
   * them. One undo step; null when the layers hold nothing to make a system from.
   */
  function createDesignSystem(
    rootIds: readonly string[],
    options: CreateDesignSystemOptions = {}
  ): DesignSystemResult | null {
    const roots = rootIds.filter((id) => ctx.graph.getNode(id))
    if (roots.length === 0) return null
    const plan = planDesignSystem(ctx.graph, roots, options.name)
    if (isEmptyPlan(plan)) return null
    const pageId = ctx.state.currentPageId
    const before = new Set(ctx.state.selectedIds)
    const finish = captureDocumentChange(ctx.graph, pageId)
    const result = applyDesignSystem(ctx.graph, plan, options)
    computeAllLayouts(ctx.graph, result.pageId)
    computeAllLayouts(ctx.graph, pageId)
    const change = finish()
    pushDocumentChange(ctx, 'Create design system', change, before, before)
    ctx.requestRender()
    return result
  }

  return { createDesignSystem }
}
