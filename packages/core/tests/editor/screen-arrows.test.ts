import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { screenArrows } from '@kalka/scene-graph'

function site() {
  const editor = createEditor()
  const page = editor.state.currentPageId
  const frame = (name: string, x: number) =>
    editor.graph.createNode('FRAME', page, { name, x, width: 100, height: 100 }).id
  const home = frame('Home', 0)
  const pricing = frame('Pricing', 300)
  const labels = () => screenArrows(editor.graph, page).map(({ label }) => label ?? '')
  return { editor, page, home, pricing, labels }
}

describe('linking screens on the canvas', () => {
  test('linking, labelling and deleting are one undo step each', () => {
    const { editor, home, pricing, labels } = site()
    const arrow = editor.linkScreens({ from: home, to: pricing })
    editor.setScreenArrowLabel(arrow?.id ?? '', 'See prices')
    editor.pickScreenArrow(arrow?.id ?? null)
    expect(editor.deletePickedScreenArrow()).toBe(true)
    expect(labels()).toEqual([])
    editor.undoAction()
    expect(labels()).toEqual(['See prices'])
    editor.undoAction()
    expect(labels()).toEqual([''])
    editor.undoAction()
    expect(labels()).toEqual([])
    editor.redoAction()
    expect(labels()).toEqual([''])
  })

  test('two screens linked already keep their arrow, with no undo step', () => {
    const { editor, home, pricing } = site()
    const first = editor.linkScreens({ from: home, to: pricing, label: 'Prices' })
    expect(editor.linkScreens({ from: home, to: pricing })).toEqual(first)
    editor.undoAction()
    expect(editor.graph.getNode(editor.state.currentPageId)?.pluginData).toEqual([])
  })

  test('a screen is not linked to itself or to another page', () => {
    const { editor, home, labels } = site()
    const elsewhere = editor.graph.createNode('FRAME', editor.graph.addPage('Other').id, {}).id
    expect(editor.linkScreens({ from: home, to: home })).toBeNull()
    expect(editor.linkScreens({ from: home, to: elsewhere })).toBeNull()
    expect(labels()).toEqual([])
  })

  test('undoing the deletion of a screen brings its arrows back', () => {
    const { editor, home, pricing, labels } = site()
    editor.linkScreens({ from: home, to: pricing, label: 'Prices' })
    editor.select([pricing])
    editor.deleteSelected()
    expect(labels()).toEqual([])
    editor.undoAction()
    expect(labels()).toEqual(['Prices'])
  })

  test('picking an arrow takes the selection from the layers', () => {
    const { editor, home, pricing } = site()
    const arrow = editor.linkScreens({ from: home, to: pricing })
    editor.select([home])
    editor.pickScreenArrow(arrow?.id ?? null)
    expect(editor.state.selectedIds.size).toBe(0)
    expect(editor.deletePickedScreenArrow()).toBe(true)
    expect(editor.deletePickedScreenArrow()).toBe(false)
  })

  test('Duplicate page copies the arrows, and undo and redo keep them', () => {
    const { editor, page, home, pricing } = site()
    editor.linkScreens({ from: home, to: pricing, label: 'Prices' })
    const copy = editor.duplicatePage(page) ?? ''
    const names = () =>
      screenArrows(editor.graph, copy).map(({ from, to, label }) => [
        editor.graph.getNode(from)?.name,
        label,
        editor.graph.getNode(to)?.name
      ])
    expect(names()).toEqual([['Home', 'Prices', 'Pricing']])
    editor.undoAction()
    editor.redoAction()
    expect(names()).toEqual([['Home', 'Prices', 'Pricing']])
  })
})
