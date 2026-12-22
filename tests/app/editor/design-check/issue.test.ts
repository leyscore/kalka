import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  countIssues,
  issueHighlight,
  issueMarkers,
  issuesByRule,
  issuesInside,
  pageIssues,
  worstIssue
} from '@/app/editor/design-check/issue'

import { finding, issuesOf } from '#tests/helpers/design-issues'

test('an issue that a second check finds again is the same object, one that changed is not', () => {
  const gap = finding('consistent-spacing', 'card', 'warning', { data: { value: 5 } })
  const padding = finding('consistent-spacing', 'card', 'warning', { data: { value: 7 } })
  const first = pageIssues('page', [gap, padding])
  expect(first.map(({ id }) => id)).toEqual([
    'consistent-spacing:card:0',
    'consistent-spacing:card:1'
  ])

  const again = pageIssues(
    'page',
    [structuredClone(gap), { ...padding, data: { value: 9 } }],
    first
  )
  expect(again[0]).toBe(first[0])
  expect(again[1]).toMatchObject({ id: first[1].id, data: { value: 9 } })
})

test('the canvas marks a layer once, for its worst problem, and leaves suggestions out', () => {
  const issues = issuesOf(
    finding('no-groups', 'hero', 'info'),
    finding('min-text-size', 'label', 'warning'),
    finding('no-default-names', 'label', 'info'),
    finding('color-contrast', 'label', 'error'),
    finding('consistent-radius', 'button', 'warning')
  )
  expect(issueMarkers(issues)).toEqual([
    { nodeId: 'label', severity: 'error', count: 2 },
    { nodeId: 'button', severity: 'warning', count: 1 }
  ])
  expect(countIssues(issues)).toEqual({ error: 1, warning: 2, info: 2 })
  expect(worstIssue(issues)?.ruleId).toBe('color-contrast')
  expect(worstIssue([])).toBeUndefined()
})

test('rules come worst first, then by how often they are broken, then by name', () => {
  const issues = issuesOf(
    finding('no-groups', 'a', 'info'),
    finding('no-groups', 'b', 'info'),
    finding('no-groups', 'c', 'info'),
    finding('min-text-size', 'a'),
    finding('consistent-radius', 'a'),
    finding('consistent-spacing', 'b'),
    finding('consistent-spacing', 'a'),
    finding('color-contrast', 'c', 'error')
  )
  const rules = issuesByRule(issues)
  expect(rules.map(({ ruleId }) => ruleId)).toEqual([
    'color-contrast',
    'consistent-spacing',
    'consistent-radius',
    'min-text-size',
    'no-groups'
  ])
  expect(rules[1].issues.map(({ nodeId }) => nodeId)).toEqual(['b', 'a'])
})

test('the selection scope has the issues of the selected layers and of all they contain', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('FRAME', page).id
  const row = graph.createNode('FRAME', card).id
  const label = graph.createNode('TEXT', row).id
  const footer = graph.createNode('FRAME', page).id
  const issues = issuesOf(...[label, footer, card].map((id) => finding('no-groups', id)))

  const inside = (...ids: string[]) =>
    issuesInside(new Set(ids), issues, graph).map(({ nodeId }) => nodeId)
  expect(inside(card)).toEqual([label, card])
  expect(inside(row, footer)).toEqual([label, footer])
  expect(inside()).toEqual([])
})

test('a touch target is outlined with the size it should have, other layers as they are', () => {
  const data = { width: 60, height: 24, minSize: 44 }
  const [target, text] = issuesOf(
    finding('touch-target-size', 'chip', 'warning', { data }),
    finding('min-text-size', 'caption', 'error', { data })
  )
  expect(issueHighlight(target)).toEqual({
    nodeId: 'chip',
    severity: 'warning',
    minSize: { width: 44, height: 44 }
  })
  expect(issueHighlight(text)).toEqual({ nodeId: 'caption', severity: 'error', minSize: undefined })
})
