import { describe, expect, test } from 'bun:test'

import { applyLintFixes, createLinter, graphFixTarget, type LintMessage } from '@kalka/core/lint'
import { SceneGraph, type VariableScope } from '@kalka/scene-graph'

function lint(graph: SceneGraph, rule: string, options?: Record<string, unknown>): LintMessage[] {
  const pageId = graph.getPages()[0].id
  return createLinter({
    rules: [rule],
    config: { rules: { [rule]: { severity: 'warning', options } } }
  }).lintGraph(graph, [pageId]).messages
}

function system(graph: SceneGraph) {
  const collection = graph.createCollection('Acme')
  const add = (name: string, value: number, scope: VariableScope) => {
    const variable = graph.createVariable(name, 'FLOAT', collection.id, value)
    variable.scopes = [scope]
    return variable
  }
  return {
    space16: add('Spacing/16', 16, 'GAP'),
    space24: add('Spacing/24', 24, 'GAP'),
    radiusMd: add('Radius/md', 12, 'CORNER_RADIUS'),
    base: add('Font size/base', 16, 'FONT_SIZE'),
    large: add('Font size/lg', 20, 'FONT_SIZE')
  }
}

describe('design system checks', () => {
  test('spacing that matches a variable is bound by a safe fix', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const { space24 } = system(graph)
    const frame = graph.createNode('FRAME', page, { layoutMode: 'VERTICAL', itemSpacing: 24 })
    const [message] = lint(graph, 'consistent-spacing')
    expect(message.fix).toEqual({
      kind: 'bind-variable',
      path: 'itemSpacing',
      variableId: space24.id,
      variableName: 'Spacing/24'
    })
    applyLintFixes(graphFixTarget(graph), [
      { nodeId: frame.id, fix: message.fix ?? { kind: 'delete' } }
    ])
    expect(graph.getNode(frame.id)?.boundVariables.itemSpacing).toBe(space24.id)
    expect(lint(graph, 'consistent-spacing')).toEqual([])
  })

  test('spacing outside the system suggests the nearest variable, which sets its value', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const { space16 } = system(graph)
    // 18 is on no scale of the system; without a system it would pass as a multiple of 2.
    const frame = graph.createNode('FRAME', page, { layoutMode: 'VERTICAL', paddingTop: 18 })
    const [message] = lint(graph, 'consistent-spacing')
    expect(message.message).toContain('not in the design system')
    expect(message.fix).toBeUndefined()
    const [suggestion] = message.suggestions ?? []
    expect(suggestion).toMatchObject({ variableId: space16.id, value: 16 })
    applyLintFixes(graphFixTarget(graph), [{ nodeId: frame.id, fix: suggestion }])
    const fixed = graph.getNode(frame.id)
    expect(fixed?.paddingTop).toBe(16)
    expect(fixed?.boundVariables.paddingTop).toBe(space16.id)
  })

  test('text sizes are held to the type scale only when the document has one', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    graph.createNode('TEXT', page, { text: 'Hi', fontSize: 19 })
    expect(lint(graph, 'consistent-font-size')).toEqual([])
    const { large } = system(graph)
    const [message] = lint(graph, 'consistent-font-size')
    expect(message.suggestions?.[0]).toMatchObject({ variableId: large.id, value: 20 })
  })

  test('radius off the system suggests the nearest radius variable', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const { radiusMd } = system(graph)
    graph.createNode('RECTANGLE', page, { width: 100, height: 100, cornerRadius: 10 })
    const [message] = lint(graph, 'consistent-radius')
    expect(message.suggestions?.[0]).toMatchObject({ variableId: radiusMd.id, value: 12 })
  })

  test('a frame that copies a component is replaced by an instance that keeps its label', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const fill = [
      { type: 'SOLID' as const, visible: true, opacity: 1, color: { r: 1, g: 0, b: 0, a: 1 } }
    ]
    const component = graph.createNode('COMPONENT', page, { name: 'Button', fills: fill })
    graph.createNode('TEXT', component.id, { text: 'Buy' })
    const copy = graph.createNode('FRAME', page, { name: 'btn', fills: fill, x: 200 })
    graph.createNode('TEXT', copy.id, { text: 'Sell' })

    const [message] = lint(graph, 'no-detached-instances')
    expect(message.nodeId).toBe(copy.id)
    const [suggestion] = message.suggestions ?? []
    expect(suggestion).toEqual({
      kind: 'use-component',
      componentId: component.id,
      componentName: 'Button'
    })
    expect(applyLintFixes(graphFixTarget(graph), [{ nodeId: copy.id, fix: suggestion }])).toBe(1)
    expect(graph.getNode(copy.id)).toBeUndefined()
    const instance = graph.getChildren(page).find((node) => node.type === 'INSTANCE')
    expect(instance?.componentId).toBe(component.id)
    expect(instance?.x).toBe(200)
    expect(graph.getChildren(instance?.id ?? '')[0]?.text).toBe('Sell')
  })

  test('names alone report a frame only when asked to', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const frame = graph.createNode('FRAME', page, { name: 'Button', layoutMode: 'HORIZONTAL' })
    graph.createNode('TEXT', frame.id, { text: 'Go' })
    expect(lint(graph, 'no-detached-instances')).toEqual([])
    expect(lint(graph, 'no-detached-instances', { byName: true })).toHaveLength(1)
  })
})
