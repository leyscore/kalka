import { describe, expect, test } from 'bun:test'

import { stacked } from '#core-tests/helpers/sketch'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { populateFigPage } from '@kalka/core/io/formats/fig'
import { initCodec } from '@kalka/core/kiwi'
import { SceneGraph } from '@kalka/scene-graph'

import type { PageSwitchProgress } from '#core/editor/pages'

/** A document with these pages, each with a text in a font of its own that `arrive` brings. */
function bookOf(...names: string[]) {
  const graph = new SceneGraph()
  const [first] = graph.getPages()
  graph.updateNode(first.id, { name: names[0] })
  const pages = new Map([[names[0], first.id]])
  for (const name of names.slice(1)) pages.set(name, graph.addPage(name).id)
  for (const [name, id] of pages)
    graph.createNode('TEXT', id, { text: name, fontFamily: `Font of ${name}` })

  const asked: string[] = []
  const late = new Map<string, ReturnType<typeof Promise.withResolvers<null>>>()
  const editor = createEditor({
    graph,
    skipInitialGraphSetup: true,
    loadFont: (family) => {
      asked.push(family)
      return late.get(family)?.promise ?? Promise.resolve(null)
    }
  })
  const shown: string[] = []
  editor.onEditorEvent('page:changed', (id) => {
    shown.push(graph.getNode(id)?.name ?? '')
  })
  return {
    editor,
    graph,
    asked,
    shown,
    page: (name: string) => pages.get(name) ?? '',
    current: () => graph.getNode(editor.state.currentPageId)?.name,
    hold: (name: string) => late.set(`Font of ${name}`, Promise.withResolvers<null>()),
    arrive: (name: string) => late.get(`Font of ${name}`)?.resolve(null)
  }
}

describe('going to a page', () => {
  test('tells how far its fonts are', async () => {
    const { editor, page, hold, arrive } = bookOf('Cover')
    hold('Cover')
    const progress: PageSwitchProgress[] = []
    const going = editor.switchPage(page('Cover'), { onProgress: (step) => progress.push(step) })
    await Promise.resolve()
    const fonts = () => progress.filter(({ phase }) => phase === 'resolving-fonts')
    expect(fonts()).not.toHaveLength(0)
    expect(fonts().some(({ completed }) => completed === 1)).toBe(false)
    arrive('Cover')
    await going
    expect(fonts().at(-1)).toMatchObject({ completed: 1, total: 1 })
  })

  test('waits, once it is ready, to be asked to show it', async () => {
    const { editor, page, hold, arrive, current, shown } = bookOf('Cover', 'Next')
    hold('Next')
    const preparing = editor.preparePage(page('Next'))
    await Promise.resolve()
    arrive('Next')
    const ready = await preparing
    expect([current(), shown]).toEqual(['Cover', []])
    expect(ready && editor.commitPageSwitch(ready)).toBe(true)
    expect([current(), shown]).toEqual(['Next', ['Next']])
  })

  test('stays on the page shown when it is given up', async () => {
    const { editor, page, hold, arrive, current } = bookOf('Cover', 'Next')
    hold('Next')
    const stop = new AbortController()
    const preparing = editor.preparePage(page('Next'), { signal: stop.signal })
    await Promise.resolve()
    stop.abort()
    arrive('Next')
    await expect(preparing).rejects.toHaveProperty('name', 'AbortError')
    expect(current()).toBe('Cover')
  })

  test('goes to the last page asked for, never to one before it', async () => {
    const { editor, page, current } = bookOf('Cover', 'Second', 'Third')
    const second = await editor.preparePage(page('Second'))
    const third = await editor.preparePage(page('Third'))
    const committed = [second, third].map((ready) => {
      const done = ready && editor.commitPageSwitch(ready)
      return [done, current()]
    })
    expect(committed).toEqual([
      [false, 'Cover'],
      [true, 'Third']
    ])
  })
})

describe('reading another page while going to one', () => {
  const going = async () => {
    const book = bookOf('Cover', 'Next', 'Other')
    book.hold('Next')
    const switching = book.editor.switchPage(book.page('Next'))
    await Promise.resolve()
    return {
      ...book,
      finish: async () => {
        book.arrive('Next')
        await switching
        expect(book.current()).toBe('Next')
      }
    }
  }

  test('to look something up in it', async () => {
    const { editor, page, finish } = await going()
    await editor.loadPageNodes(page('Other'))
    await finish()
  })

  test('to draw it elsewhere, which loads its fonts and lays it out once for all who ask', async () => {
    const { editor, graph, page, asked, finish } = await going()
    const row = graph.createNode('FRAME', page('Other'), {
      width: 10,
      height: 10,
      ...stacked('HORIZONTAL', 'HUG', 'FIXED')
    })
    graph.createNode('FRAME', row.id, { width: 30, height: 10 })
    const prepare = () => editor.preparePageNodes(page('Other'))
    const ready = [...(await Promise.all([prepare(), prepare()])), await prepare()]
    expect(ready).toEqual([true, true, true])
    expect(asked.filter((family) => family === 'Font of Other')).toHaveLength(1)
    expect(graph.getNode(row.id)?.width).toBe(30)
    await finish()
  })
})

test('a page is not ready when its document is gone by then', async () => {
  const { editor, page, hold, arrive } = bookOf('Cover', 'Next')
  hold('Next')
  const preparing = editor.preparePageNodes(page('Next'))
  await Promise.resolve()
  editor.replaceGraph(new SceneGraph())
  arrive('Next')
  expect(await preparing).toBe(false)
})

test("a page's layers, read from the opened file, are drawn once and not one by one", async () => {
  await initCodec()
  const source = new SceneGraph()
  const second = source.addPage('Second')
  for (let i = 0; i < 30; i++) source.createNode('RECTANGLE', second.id, { name: `Layer ${i}` })
  const bytes = await exportFigFile(source)
  const graph = await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
  const editor = createEditor({ graph })
  await Promise.resolve()

  let draws = 0
  editor.onEditorEvent('render:requested', () => {
    draws += 1
  })
  const page = graph.getPages()[1].id
  expect(graph.getChildren(page)).toHaveLength(0)
  expect(populateFigPage(graph, page)).toBe(true)
  await Promise.resolve()
  expect(graph.getChildren(page)).toHaveLength(30)
  expect(draws).toBe(1)
  editor.dispose()
})
