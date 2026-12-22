import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { layerIssueMarks } from '@/app/editor/design-check/layers'

import { finding, issuesOf } from '#tests/helpers/design-issues'

test('containers show the worst problem inside them, unless they have one of their own', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const screen = graph.createNode('FRAME', page).id
  const card = graph.createNode('FRAME', screen).id
  const row = graph.createNode('FRAME', card).id
  const label = graph.createNode('TEXT', row).id
  const icon = graph.createNode('VECTOR', screen).id
  const clean = graph.createNode('FRAME', screen).id

  const marks = layerIssueMarks(
    issuesOf(
      finding('touch-target-size', icon),
      finding('consistent-spacing', card),
      finding('no-groups', clean, 'info'),
      finding('min-text-size', label),
      finding('color-contrast', label, 'error')
    ),
    graph
  )
  expect(Object.fromEntries(marks)).toEqual({
    [icon]: { severity: 'warning', count: 1, own: true },
    [card]: { severity: 'warning', count: 1, own: true },
    [label]: { severity: 'error', count: 2, own: true },
    [row]: { severity: 'error', count: 0, own: false },
    [screen]: { severity: 'error', count: 0, own: false }
  })
})
