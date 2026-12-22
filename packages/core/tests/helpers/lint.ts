import type { Editor } from '@kalka/core/editor'
import {
  applyLintFixes,
  createLinter,
  graphFixTarget,
  type LintFix,
  type LintMessage
} from '@kalka/core/lint'
import { SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

export const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 }
export const SILVER: Color = { r: 0.8, g: 0.8, b: 0.8, a: 1 }
export const SKY: Color = { r: 0.23, g: 0.51, b: 0.96, a: 1 }

export const paint = (color: Color, opacity = 1): Fill => ({
  type: 'SOLID',
  color,
  opacity,
  visible: true
})

interface Suggested {
  nodeId: string
  fix: LintFix
}

/** All that findings suggest, for the layers they are about. */
export function suggestedBy(messages: readonly LintMessage[]): Suggested[] {
  return messages.flatMap(({ nodeId, suggestions = [] }) =>
    suggestions.map((fix) => ({ nodeId, fix }))
  )
}

/** A page to draw on and to check, one rule at a time. */
export function openSheet(graph: Editor['graph'] = new SceneGraph()) {
  const [{ id: pageId }] = graph.getPages()
  const draw = (type: SceneNode['type'], fields: Partial<SceneNode> = {}, parentId = pageId) =>
    graph.createNode(type, parentId, fields)

  const check = (rules: string | string[], options?: Record<string, unknown>): LintMessage[] => {
    const names = [rules].flat()
    const asked = { severity: 'warning', options } as const
    const linter = createLinter({
      rules: names,
      config: { rules: Object.fromEntries(names.map((name) => [name, asked])) }
    })
    return linter.lintGraph(graph, [pageId]).messages
  }
  return {
    graph,
    pageId,
    draw,
    check,
    /** The layers that a rule finds something wrong with. */
    found: (rule: string) => check(rule).map(({ nodeId }) => nodeId),
    /** Makes changes, and says how many could be made. */
    apply: (fixes: Parameters<typeof applyLintFixes>[1]) =>
      applyLintFixes(graphFixTarget(graph), fixes),
    /** A layer as it is now. */
    now({ id }: SceneNode): SceneNode {
      const node = graph.getNode(id)
      if (!node) throw new Error(`Layer ${id} is gone`)
      return node
    },
    colorVariable(name: string, value: Color): string {
      const { id } = graph.createCollection('Colors')
      return graph.createVariable(name, 'COLOR', id, value).id
    }
  }
}
