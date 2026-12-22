import { expect, test } from 'bun:test'

import { firstPageId } from '#core-tests/helpers/scene'

import { createLinter } from '@kalka/core/lint'
import { SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'

const gray = (level: number): Fill => ({
  type: 'SOLID',
  color: { r: level, g: level, b: level, a: 1 },
  opacity: 1,
  visible: true
})

/** What the Recommended preset finds in a white frame, and in a label inside it if any. */
function findings(frame: Partial<SceneNode>, label?: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const { id } = graph.createNode('FRAME', firstPageId(graph), { fills: [gray(1)], ...frame })
  if (label) graph.createNode('TEXT', id, { name: 'Greeting', text: 'Hello', ...label })
  const { messages } = createLinter({ preset: 'recommended' }).lintGraph(graph, [id])
  return messages.map(({ ruleId }) => ruleId)
}

test('a frame left as it was created is reported for its name and for being empty', () => {
  const found = findings({ name: 'Frame 1', fills: [] })
  expect(found).toContain('no-default-names')
  expect(found).toContain('no-empty-frames')
})

test('a named frame that holds something is reported for neither', () => {
  const found = findings({ name: 'Card', fills: [] }, { fills: [gray(0)] })
  expect(found).not.toContain('no-default-names')
  expect(found).not.toContain('no-empty-frames')
})

test('text too close to the color behind it is reported, and black on white is not', () => {
  expect(findings({ name: 'Card' }, { fills: [gray(0.8)] })).toContain('color-contrast')
  expect(findings({ name: 'Card' }, { fills: [gray(0)] })).not.toContain('color-contrast')
})
