import { expect, test } from 'bun:test'

import { createDefaultEditorState } from '@kalka/core/editor'

import { createCanvasPanes } from '@/app/editor/panes'

function setup() {
  const state = createDefaultEditorState('home')
  const panes = createCanvasPanes(state)
  const first = panes.activePaneId.value
  const split = (paneId = panes.activePaneId.value) => {
    const added = panes.splitPane(paneId, 'horizontal')
    if (added === null) throw new Error('There was no room for another pane')
    return added
  }
  return { state, panes, first, split }
}

test('a new pane looks at the same spot, with nothing selected in it', () => {
  const { state, panes, first, split } = setup()
  Object.assign(state, { panX: 40, zoom: 2, selectedIds: new Set(['card']), hoveredNodeId: 'card' })
  const second = split()

  expect(panes.activePaneId.value).toBe(second)
  expect(state).toMatchObject({ currentPageId: 'home', panX: 40, zoom: 2, hoveredNodeId: null })
  expect(state.selectedIds.size).toBe(0)
  expect(panes.getPaneRenderState(first).selectedIds).toEqual(new Set(['card']))
})

test('each pane goes its own way and finds its view back', () => {
  const { state, panes, first, split } = setup()
  const second = split()
  Object.assign(state, { panX: 120, zoom: 3, currentPageId: 'about' })
  expect(panes.getPaneRenderState(first)).toMatchObject({ panX: 0, zoom: 1, currentPageId: 'home' })

  expect(panes.setActivePane(first)).toBe(true)
  expect(state).toMatchObject({ panX: 0, zoom: 1, currentPageId: 'home' })
  expect(panes.getPaneRenderState(second)).toMatchObject({ panX: 120, zoom: 3 })

  state.zoom = 5
  panes.setActivePane(second)
  expect(state).toMatchObject({ panX: 120, zoom: 3, currentPageId: 'about' })
  expect(panes.getPaneRenderState(first).zoom).toBe(5)
})

test('the active pane is seen as the editor is now, not as it was when it was split', () => {
  const { state, panes, split } = setup()
  const second = split()
  state.zoom = 4
  expect(panes.getPaneRenderState(second).zoom).toBe(4)
})

test('what the panes share is the same in all of them', () => {
  const { state, panes, first, split } = setup()
  split()
  state.activeTool = 'RECTANGLE'
  expect(panes.getPaneRenderState(first).activeTool).toBe('RECTANGLE')
})

test('closing the active pane goes back to the first one left', () => {
  const { state, panes, first, split } = setup()
  split()
  const third = split()
  state.zoom = 9
  expect(panes.closePane(third)).toBe(true)
  expect(panes.activePaneId.value).toBe(first)
  expect(state.zoom).toBe(1)
  expect(panes.visiblePaneCount.value).toBe(2)
})

test('closing another pane leaves the active one alone', () => {
  const { state, panes, first, split } = setup()
  const second = split()
  state.zoom = 9
  expect(panes.closePane(first)).toBe(true)
  expect(panes.activePaneId.value).toBe(second)
  expect(state.zoom).toBe(9)
  expect(panes.splitTree.value).toEqual({ type: 'pane', paneId: second })
})

test('the last pane stays, and a fifth does not fit', () => {
  const { panes, first, split } = setup()
  expect(panes.closePane(first)).toBe(false)
  split()
  split()
  expect(panes.canSplitPane.value).toBe(true)
  split()
  expect(panes.canSplitPane.value).toBe(false)
  expect(panes.splitPane(first, 'vertical')).toBeNull()
  expect(panes.visiblePaneCount.value).toBe(4)
})

test('a pane that is not there cannot be used', () => {
  const { panes, first, split } = setup()
  const closed = split()
  panes.closePane(closed)
  expect(panes.setActivePane(closed)).toBe(false)
  expect(panes.splitPane(closed, 'vertical')).toBeNull()
  expect(panes.closePane(closed)).toBe(false)
  expect(panes.activePaneId.value).toBe(first)
})
