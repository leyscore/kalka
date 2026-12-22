import { expect, test } from 'bun:test'

import type { SceneNode } from '@kalka/scene-graph'
import { guideOwnersOnPage } from '@kalka/scene-graph/guides'

import { frame, stage } from './helpers/stage'

const GUIDED: Partial<SceneNode> = { guides: [{ id: 'guide', axis: 'x', position: 10 }] }

/** Two pages, and the names of what has guides on each. */
function pages(...sketches: Parameters<typeof stage>) {
  const s = stage(...sketches)
  s.graph.updateNode(s.page, { name: 'First' })
  const other = s.graph.addPage('Other').id
  const guided = () =>
    [s.page, other].map((page) =>
      guideOwnersOnPage(s.graph, page)
        .map(({ name }) => name)
        .toSorted()
    )
  return { s, other, guided }
}

test('guides are found on a page itself and in its frames at any depth', () => {
  const { s, other, guided } = pages(frame('Top', {}, frame('Nested', GUIDED)), frame('Plain'))
  s.graph.updateNode(s.page, GUIDED)
  s.draw(other, frame('Elsewhere', GUIDED))
  expect(guided()).toEqual([['First', 'Nested'], ['Elsewhere']])
})

test('guides are still found after any change of the document', () => {
  const { s, other, guided } = pages(frame('Frame'))
  const { graph, id } = s
  expect(guided()).toEqual([[], []])

  graph.updateNode(id('Frame'), GUIDED)
  expect(guided()).toEqual([['Frame'], []])
  s.draw(s.page, frame('Late', GUIDED))
  expect(guided()).toEqual([['Frame', 'Late'], []])
  graph.reparentNode(id('Late'), other)
  expect(guided()).toEqual([['Frame'], ['Late']])
  graph.updateNode(id('Frame'), { guides: [] })
  graph.deleteNode(id('Late'))
  expect(guided()).toEqual([[], []])
})
