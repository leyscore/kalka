import { expect, spyOn, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'

import { fitDemoFirstScreen, fitDemoPagesOnFirstVisit } from '@/app/demo/viewport'

/** An editor with a second page, holding a phone screen, and the areas it was made to show. */
function editorWithTwoPages() {
  const editor = createEditor()
  const shown = spyOn(editor, 'zoomToBounds')
  const second = editor.graph.addPage('Second').id
  editor.graph.createNode('FRAME', second, { x: 500, y: 300, width: 320, height: 640 })
  const { state } = editor
  return {
    editor,
    pages: [state.currentPageId, second],
    areas: () => shown.mock.calls,
    view: () => [state.panX, state.panY, state.zoom]
  }
}

test('a page is framed on its first visit, then kept as the person left it', async () => {
  const { editor, pages, areas, view } = editorWithTwoPages()
  const [home, second] = pages
  fitDemoPagesOnFirstVisit(editor, [second])
  await editor.switchPage(second)
  expect(areas()).toEqual([[{ x: 500, y: 300, width: 320, height: 200 }]])
  editor.pan(-30, 45)
  const left = view()
  await editor.switchPage(home)
  await editor.switchPage(second)
  expect(areas()).toHaveLength(1)
  expect(view()).toEqual(left)
})

test('a page can be framed another way, until told to stop', async () => {
  const { editor, pages, areas } = editorWithTwoPages()
  let framed = 0
  const stop = fitDemoPagesOnFirstVisit(editor, pages, () => framed++)
  await editor.switchPage(pages[1])
  expect([framed, areas()]).toEqual([1, []])
  stop()
  await editor.switchPage(pages[0])
  expect(framed).toBe(1)
})

test('another document is not framed, even one with a page of the same ID', async () => {
  const { editor, areas } = editorWithTwoPages()
  const document = new SceneGraph()
  const page = document.addPage('Theirs').id
  document.createNode('FRAME', page, { width: 100, height: 100 })
  fitDemoPagesOnFirstVisit(editor, [page])
  editor.replaceGraph(document)
  await editor.switchPage(page)
  expect(areas()).toEqual([])
})

test.each([
  ['the first screen of a long page', 7200, 900],
  ['the whole of a short one', 500, 500]
])('what is framed is %s', (_, height, seen) => {
  const { editor, areas } = editorWithTwoPages()
  const layer = { x: 40, y: 60, width: 1440, height }
  editor.graph.createNode('FRAME', editor.state.currentPageId, layer)
  fitDemoFirstScreen(editor)
  expect(areas()).toEqual([[{ ...layer, height: seen }]])
})
