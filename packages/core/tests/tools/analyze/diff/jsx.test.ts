import { expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor, graphFromPageSnapshot } from '@kalka/core/editor'
import { diffPageLayersJSX } from '@kalka/core/tools'

test('lists the top-level layers whose JSX differs, the deleted ones last', () => {
  const editor = createEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const hero = graph.createNode('FRAME', pageId, { name: 'Hero' })
  const heading = graph.createNode('TEXT', hero.id, { name: 'Heading', text: 'Winter' })
  const old = graph.createNode('RECTANGLE', pageId, { name: 'Old' })
  graph.createNode('RECTANGLE', pageId, { name: 'Same' })
  const start = expectDefined(graphFromPageSnapshot(graph, editor.snapshotPage(pageId)))
  expect(diffPageLayersJSX({ before: start, after: graph }, pageId)).toEqual([])

  graph.updateNode(heading.id, { text: 'Spring' })
  graph.deleteNode(old.id)
  const fresh = graph.createNode('ELLIPSE', pageId, { name: 'Fresh' })

  const [edited, added, deleted, ...rest] = diffPageLayersJSX(
    { before: start, after: graph },
    pageId
  )
  expect(rest).toEqual([])
  expect(edited.id).toBe(hero.id)
  expect(edited.patch).toMatch(/^-.*Winter/m)
  expect(edited.patch).toMatch(/^\+.*Spring/m)
  expect(edited.patch).not.toContain('No newline at end of file')
  expect(added).toMatchObject({ id: fresh.id, before: '' })
  expect(deleted).toMatchObject({ id: old.id, after: '' })
})
