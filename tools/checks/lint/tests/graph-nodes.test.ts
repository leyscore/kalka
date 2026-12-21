import { describe, expect, test } from 'bun:test'

import { lint, ruleDiagnostics } from './helpers/lint.ts'

const rule = 'no-direct-graph-nodes'
const rules = { [`kalka/${rule}`]: 'error' }
const FILE = 'packages/vue/src/canvas/layers.ts'

describe('no-direct-graph-nodes', () => {
  test.each([
    'const count = graph.nodes.size',
    'const node = sceneGraph.nodes.get(id)',
    'for (const node of store.graph.nodes.values()) visit(node)',
    'const nodes = this.graph.nodes'
  ])('rejects %s', async (source) => {
    expect(ruleDiagnostics(await lint(source, rules, FILE), rule)).toHaveLength(1)
  })

  test.each([
    ['the graph methods', 'const count = graph.nodeCount + (graph.getNode(id) ? 1 : 0)', FILE],
    ['an unrelated nodes field', 'const sizes = cluster.nodes.map((n) => n.width)', FILE],
    [
      'the scene-graph package',
      'const node = this.graph.nodes.get(id)',
      'packages/scene-graph/src/copy.ts'
    ]
  ])('accepts %s', async (_name, source, file) => {
    expect(ruleDiagnostics(await lint(source, rules, file), rule)).toHaveLength(0)
  })
})
