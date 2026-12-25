import { describe, expect, test } from 'bun:test'

import { PROJECT_KINDS, projectPagesFrom, type ProjectPage } from '@kalka/scene-graph'
import { projectMessages } from '@kalka/vue'

import { createEditorStore } from '@/app/editor/session'
import { drawnPages, drawPagesPrompt, placeEmptyScreen } from '@/app/project/plan/screens'
import { startingPages } from '@/app/project/plan/templates'

function only(pages: ProjectPage[]): ProjectPage {
  const [page] = pages
  if (!page) throw new Error('no page')
  return page
}

describe('the plan of a project in the app', () => {
  test('every kind begins with pages that all have sections', () => {
    for (const kind of PROJECT_KINDS) {
      const pages = projectPagesFrom(startingPages(kind, projectMessages.get()))
      expect(pages.length).toBeGreaterThan(1)
      expect(pages.every(({ sections }) => sections.length > 0)).toBe(true)
    }
  })

  test('an empty screen has a frame per section, fills it whole, and is one undo step', () => {
    const store = createEditorStore()
    const page = only(projectPagesFrom([{ name: 'Home', sections: ['Header', 'Hero', 'Footer'] }]))
    expect(drawnPages(store.graph, [page]).size).toBe(0)
    const id = placeEmptyScreen(store, page, 'mobile')
    expect(drawnPages(store.graph, [page]).get(page.id)).toBe(id)
    const sections = store.graph.getChildren(id)
    expect(sections.map(({ name }) => name)).toEqual(['Header', 'Hero', 'Footer'])
    expect(sections.reduce((height, { height: own }) => height + own, 0)).toBe(844)
    expect(store.graph.getNode(id)?.width).toBe(390)
    store.undo.undo()
    expect(drawnPages(store.graph, [page]).size).toBe(0)
  })

  test('a second screen stands beside the first', () => {
    const store = createEditorStore()
    const [home, about] = projectPagesFrom([
      { name: 'Home', sections: [] },
      { name: 'About', sections: [] }
    ])
    if (!home || !about) throw new Error('no pages')
    placeEmptyScreen(store, home, null)
    const second = store.graph.getNode(placeEmptyScreen(store, about, null))
    expect(second?.x).toBeGreaterThan(1440)
    expect(second?.y).toBe(0)
  })

  test('the agent is given the pages, their sections and the width of a screen', () => {
    const prompt = drawPagesPrompt(
      projectPagesFrom([{ name: 'Cart $&', sections: ['Summary'] }]),
      'mobile'
    )
    expect(prompt).toContain('- Cart $&: Summary')
    expect(prompt).toContain('390 px')
  })
})
