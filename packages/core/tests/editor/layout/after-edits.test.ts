import { describe, expect, test } from 'bun:test'

import { box, frame, stage, type Drawing } from '#core-tests/helpers/stage'

import { computeLayout } from '@kalka/core/layout'

import { createLayoutRunner } from '#core/layout/mutations'

/** A frame as large as the row of layers in it. */
const row = (name: string, ...inside: Drawing[]) =>
  frame(
    name,
    { layoutMode: 'HORIZONTAL', primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' },
    ...inside
  )
const block = (name: string, width: number) => box(name, { width, height: 20 })

describe('an edit run with layout', () => {
  function rows() {
    const drawn = stage([row('Left', block('A', 40), block('B', 60)), row('Right', block('C', 5))])
    const { graph } = drawn.editor
    const { runLayoutForNode, runMutationWithLayout } = createLayoutRunner(() => graph)
    for (const id of drawn.ids('Left', 'Right')) runLayoutForNode(id)
    const widths = () => drawn.each('width', 'Left', 'Right')
    expect(widths()).toEqual([100, 5])
    return { ...drawn, graph, widths, run: runMutationWithLayout }
  }

  test('fits the frame a layer was deleted from', async () => {
    const { graph, page, id, widths, run } = rows()
    await run(() => graph.deleteNode(id('A')), page)
    expect(widths()).toEqual([60, 5])
  })

  test('fits both the frame a layer left and the one it went to', async () => {
    const { graph, page, ids, widths, run } = rows()
    const [a, right] = ids('A', 'Right')
    await run(() => graph.reparentNode(a, right), page)
    expect(widths()).toEqual([60, 45])
  })
})

describe('laying out', () => {
  const many = () => Array.from({ length: 50 }, (_, index) => block(`Block ${index}`, index + 1))

  test('writes nothing the second time', () => {
    const { editor, id } = stage([row('Row', ...many())])
    let written = 0
    editor.graph.onNodeEvents({ updated: () => void written++ })
    computeLayout(editor.graph, id('Row'))
    expect(written).toBeGreaterThan(0)
    written = 0
    computeLayout(editor.graph, id('Row'))
    expect(written).toBe(0)
  })

  test('asks for one drawing, after it, however many layers move', async () => {
    const { editor, id } = stage([row('Row', ...many())])
    await Promise.resolve()
    let asked = 0
    editor.onEditorEvent('render:requested', () => void asked++)
    computeLayout(editor.graph, id('Row'))
    expect(asked).toBe(0)
    await Promise.resolve()
    expect(asked).toBe(1)
  })
})
