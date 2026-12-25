import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  addProjectReference,
  addProjectRule,
  cloneNodeProps,
  componentNameIn,
  editProjectRule,
  emptyProjectMemory,
  isProjectMemoryEmpty,
  projectMemoryMarkdown,
  projectMemoryOf,
  projectMemorySections,
  projectMemorySchema,
  recordProjectDecision,
  removeProjectDecision,
  removeProjectRule,
  restoreProjectDecision,
  restoreProjectRule,
  SceneGraph,
  setComponentUsage,
  componentUsageOf,
  setProjectBrief
} from '@kalka/scene-graph'

describe('project memory', () => {
  test('a new document knows nothing and keeps no memory on its root', () => {
    const graph = new SceneGraph()
    expect(projectMemoryOf(graph)).toEqual(emptyProjectMemory())
    expect(graph.getNode(graph.rootId)?.projectMemory).toBeNull()
  })

  test('the brief is written field by field', () => {
    const graph = new SceneGraph()
    setProjectBrief(graph, { audience: 'Bike shops' })
    setProjectBrief(graph, { goal: 'Book a repair in a minute' })
    expect(projectMemoryOf(graph).brief).toEqual({
      about: '',
      audience: 'Bike shops',
      problem: '',
      goal: 'Book a repair in a minute'
    })
  })

  test('rules are one line each, never blank, never twice', () => {
    const graph = new SceneGraph()
    expect(addProjectRule(graph, '  Never a purple gradient ')?.text).toBe(
      'Never a purple gradient'
    )
    expect(addProjectRule(graph, 'never a PURPLE gradient')).toBeNull()
    expect(addProjectRule(graph, '   ')).toBeNull()
    expect(projectMemoryOf(graph).rules.map((rule) => rule.text)).toEqual([
      'Never a purple gradient'
    ])
  })

  test('a removed rule comes back in its place, and an emptied rule is removed', () => {
    const graph = new SceneGraph()
    addProjectRule(graph, 'One')
    const two = addProjectRule(graph, 'Two')
    addProjectRule(graph, 'Three')
    const removed = removeProjectRule(graph, two?.id ?? '')
    expect(projectMemoryOf(graph).rules.map((rule) => rule.text)).toEqual(['One', 'Three'])
    if (removed) restoreProjectRule(graph, removed.rule, removed.index)
    expect(projectMemoryOf(graph).rules.map((rule) => rule.text)).toEqual(['One', 'Two', 'Three'])
    editProjectRule(graph, two?.id ?? '', ' ')
    expect(projectMemoryOf(graph).rules.map((rule) => rule.text)).toEqual(['One', 'Three'])
  })

  test('a decision is journaled with what was kept and set aside, and can be taken back', () => {
    const graph = new SceneGraph()
    const decision = recordProjectDecision(
      graph,
      {
        title: 'Versions of Home',
        chosen: 'Version B, Bold',
        rejected: ['Version A, Classic', 'Version A, Classic', ' '],
        nodeIds: ['1:2'],
        source: 'versions'
      },
      1000
    )
    expect(decision).toMatchObject({
      chosen: 'Version B, Bold',
      rejected: ['Version A, Classic'],
      nodeIds: ['1:2'],
      source: 'versions',
      at: 1000
    })
    expect(removeProjectDecision(graph, decision.id)).toEqual(decision)
    expect(projectMemoryOf(graph).decisions).toEqual([])
    expect(graph.getNode(graph.rootId)?.projectMemory).toBeNull()
    restoreProjectDecision(graph, decision)
    expect(projectMemoryOf(graph).decisions).toEqual([decision])
  })

  test('the same link is referenced once', () => {
    const graph = new SceneGraph()
    const first = addProjectReference(graph, {
      kind: 'site',
      title: 'Linear',
      url: 'https://linear.app'
    })
    const again = addProjectReference(graph, {
      kind: 'site',
      title: 'Linear again',
      url: 'https://linear.app'
    })
    expect(again.id).toBe(first.id)
    expect(projectMemoryOf(graph).references).toHaveLength(1)
  })

  test('a component usage is kept by component, and an empty one is removed', () => {
    const graph = new SceneGraph()
    setComponentUsage(graph, '4:1', { when: 'The one main action of a screen' })
    expect(componentUsageOf(graph, '4:1').when).toBe('The one main action of a screen')
    setComponentUsage(graph, '4:1', { when: '' })
    expect(isProjectMemoryEmpty(projectMemoryOf(graph))).toBe(true)
  })

  test('a stored memory drops what does not read, not the whole', () => {
    const parsed = v.parse(projectMemorySchema, {
      rules: [
        { id: 'a', text: 'Kept', at: 1 },
        { id: 'b' },
        'nonsense',
        { id: 'a', text: 'Twice', at: 2 }
      ],
      decisions: [{ id: 'd', title: 'T', chosen: 'C', at: 3, source: 'unknown' }],
      components: { x: { when: 'w' }, y: 4 }
    })
    expect(parsed.rules).toEqual([{ id: 'a', text: 'Kept', at: 1 }])
    expect(parsed.decisions).toEqual([])
    expect(parsed.components).toEqual({ x: { when: 'w', avoid: '', accessibility: '' } })
    expect(parsed.brief).toEqual({ about: '', audience: '', problem: '', goal: '' })
  })

  test('a copied root keeps its own memory', () => {
    const graph = new SceneGraph()
    addProjectRule(graph, 'Buttons in capitals')
    const root = graph.getNode(graph.rootId)
    if (!root) throw new Error('no root')
    const copy = cloneNodeProps(root, null)
    expect(copy.projectMemory).toEqual(root.projectMemory)
    expect(copy.projectMemory).not.toBe(root.projectMemory)
  })
})

describe('project memory as Markdown', () => {
  test('says only what is known, newest decisions kept, components by name', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const button = graph.createNode('COMPONENT', page.id, { name: 'Button' })
    setProjectBrief(graph, { goal: 'Book a repair' })
    addProjectRule(graph, 'Buttons in capitals')
    recordProjectDecision(graph, { title: 'Old', chosen: 'A' }, 1)
    recordProjectDecision(graph, { title: 'New', chosen: 'B', rejected: ['C'], why: 'Clearer' }, 2)
    setComponentUsage(graph, button.id, { avoid: 'Two side by side' })
    setComponentUsage(graph, 'gone', { when: 'Never shown' })

    const sections = projectMemorySections(projectMemoryOf(graph), {
      componentName: componentNameIn(graph),
      decisions: 1
    })
    expect(sections.map((section) => section.title)).toEqual([
      'Brief',
      'Rules',
      'Decisions',
      'How to use the components'
    ])
    const text = sections.map((section) => section.text).join('\n')
    expect(text).toContain('Book a repair')
    expect(text).toContain('Buttons in capitals')
    expect(text).toContain('Set aside: C')
    expect(text).not.toContain('Old')
    expect(text).toContain('**Button**')
    expect(text).not.toContain('Never shown')
  })

  test('an empty memory writes nothing', () => {
    expect(projectMemoryMarkdown(emptyProjectMemory(), { componentName: () => undefined })).toBe('')
  })
})
