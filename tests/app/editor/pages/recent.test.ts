import { expect, test } from 'bun:test'

import { times } from 'es-toolkit/compat'
import { effectScope } from 'vue'

import { createEditor } from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'

import { useRecentPages } from '@/app/editor/pages/recent'

function setup(pageCount: number) {
  const editor = createEditor()
  const pages = [
    editor.state.currentPageId,
    ...times(pageCount - 1, (index) => editor.graph.addPage(`Page ${index}`).id)
  ]
  const scope = effectScope(true)
  const recent = scope.run(() => useRecentPages(editor))
  const visit = async (...ids: string[]) => {
    for (const id of ids) await editor.switchPage(id)
  }
  return { editor, pages, visit, scope, recent: () => recent?.value }
}

test('goes from the page the document is on back to the first one visited', async () => {
  const { pages, visit, recent } = setup(3)
  const [home, shop, blog] = pages
  expect(recent()).toEqual([home])
  await visit(shop, blog, shop)
  expect(recent()).toEqual([shop, blog, home])
})

test('forgets the pages visited long ago', async () => {
  const { pages, visit, recent } = setup(12)
  await visit(...pages)
  expect(recent()).toEqual(pages.slice(-8).reverse())
})

test('another document starts over', async () => {
  const { editor, pages, visit, recent } = setup(2)
  await visit(pages[1])
  editor.replaceGraph(new SceneGraph())
  expect(recent()).toEqual([editor.state.currentPageId])
})

test('stops listening with its scope', async () => {
  const { pages, visit, scope, recent } = setup(2)
  scope.stop()
  await visit(pages[1])
  expect(recent()).toEqual([pages[0]])
})
