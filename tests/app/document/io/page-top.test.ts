import { expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'

import { fitPageTop } from '@/app/document/io/viewport'

/** A 1440-wide page in a 1200 × 800 view. */
function pageOf(height: number) {
  const editor = createEditor({ getViewportSize: () => ({ width: 1200, height: 800 }) })
  editor.graph.createNode('FRAME', editor.state.currentPageId, {
    x: 0,
    y: 0,
    width: 1440,
    height
  })
  return editor
}

test('opens a long page on its first screen, its width across the view', () => {
  const editor = pageOf(12_000)
  const calls: number[][] = []
  const view = { width: 1200, height: 800 }
  fitPageTop(
    {
      graph: editor.graph,
      state: editor.state,
      zoomToBounds: (minX, minY, maxX, maxY) => {
        calls.push([minX, minY, maxX, maxY])
      }
    },
    view
  )
  // Its top, as tall as the view shows at the width that fits: not the whole 12 000 px page.
  expect(calls).toEqual([[0, 0, 1440, 960]])
  editor.dispose()
})

test('reads the page at no more than 100 % and keeps its top in view', () => {
  const editor = pageOf(12_000)
  fitPageTop(editor, { width: 1200, height: 800 })
  expect(editor.state.zoom).toBeLessThanOrEqual(1)
  expect(editor.state.zoom).toBeGreaterThan(0.5)
  // The page's top edge shows below the view's top.
  expect(editor.state.panY).toBeGreaterThanOrEqual(0)
  expect(editor.state.panY).toBeLessThan(120)
  editor.dispose()
})

test('fits a page shorter than the view whole', () => {
  const editor = pageOf(400)
  const calls: number[][] = []
  fitPageTop(
    {
      graph: editor.graph,
      state: editor.state,
      zoomToBounds: (minX, minY, maxX, maxY) => {
        calls.push([minX, minY, maxX, maxY])
      }
    },
    { width: 1200, height: 800 }
  )
  expect(calls).toEqual([[0, 0, 1440, 400]])
  editor.dispose()
})
