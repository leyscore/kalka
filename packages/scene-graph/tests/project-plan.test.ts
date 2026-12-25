import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  emptyProjectMemory,
  isProjectMemoryEmpty,
  isScreenOfPage,
  PROJECT_PLAN_LIMITS,
  projectMemoryMarkdown,
  projectMemoryOf,
  projectMemorySchema,
  projectPagesFrom,
  SceneGraph,
  setProjectKind,
  setProjectPages
} from '@kalka/scene-graph'

const outline = (pages: ReturnType<typeof projectPagesFrom>) =>
  pages.map(({ name, sections }) => [name, ...sections.map((section) => section.name)])

describe('the plan of a project', () => {
  test('names are trimmed, blank ones left out, and a page given twice is one', () => {
    const pages = projectPagesFrom([
      { name: ' Home ', sections: ['Hero', ' ', 'Footer '] },
      { name: 'home', sections: ['Other'] },
      { name: '', sections: ['Lost'] }
    ])
    expect(outline(pages)).toEqual([['Home', 'Hero', 'Footer']])
  })

  test('a page written again keeps its id, and a section used twice has two', () => {
    const [home] = projectPagesFrom([{ name: 'Home', sections: [] }])
    const [about, again] = projectPagesFrom(
      [
        { name: 'About', sections: ['Text', 'Text'] },
        { name: 'HOME', sections: [] }
      ],
      home ? [home] : []
    )
    expect(again?.id).toBe(home?.id ?? '')
    expect(new Set(about?.sections.map(({ id }) => id)).size).toBe(2)
  })

  test('a plan is no longer than an agent can read', () => {
    const sections = Array.from({ length: 99 }, (_, index) => `Section ${index}`)
    const pages = projectPagesFrom(sections.map((name) => ({ name, sections })))
    expect(pages).toHaveLength(PROJECT_PLAN_LIMITS.pages)
    expect(pages[0]?.sections).toHaveLength(PROJECT_PLAN_LIMITS.sections)
  })

  test('a screen is a page by its name, whatever the case', () => {
    const [page] = projectPagesFrom([{ name: 'Sign in', sections: [] }])
    if (!page) throw new Error('no page')
    expect(isScreenOfPage('sign IN ', page)).toBe(true)
    expect(isScreenOfPage('Sign in 2', page)).toBe(false)
  })

  test('the kind and the pages are part of what agents read', () => {
    const graph = new SceneGraph()
    setProjectKind(graph, 'shop')
    setProjectPages(graph, projectPagesFrom([{ name: 'Cart', sections: ['Summary', 'Payment'] }]))
    const memory = projectMemoryOf(graph)
    expect(isProjectMemoryEmpty(memory)).toBe(false)
    expect(projectMemoryMarkdown(memory, { componentName: () => undefined })).toContain('- Cart: Summary, Payment')
    expect(v.parse(projectMemorySchema, structuredClone(memory))).toEqual(memory)
  })

  test('the memory of an older document has no kind, no pages and no words on what it is', () => {
    const { kind: _kind, pages: _pages, ...older } = emptyProjectMemory()
    const brief = { audience: 'Bike shops', problem: '', goal: '' }
    const read = v.parse(projectMemorySchema, { ...older, brief })
    expect(read).toMatchObject({ kind: null, pages: [], brief: { ...brief, about: '' } })
  })

  test('a page that cannot be read is left out, and a kind unknown here is none', () => {
    const read = v.parse(projectMemorySchema, {
      ...emptyProjectMemory(),
      kind: 'hologram',
      pages: [{ id: 'a', name: 'Home', sections: [{ id: 'b' }, 4] }, { name: 'No id' }]
    })
    expect(read.kind).toBeNull()
    expect(read.pages).toEqual([{ id: 'a', name: 'Home', sections: [] }])
  })
})
