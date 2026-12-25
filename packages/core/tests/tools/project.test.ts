import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS, CORE_TOOLS } from '@kalka/core/tools'
import { projectMemoryOf, SceneGraph } from '@kalka/scene-graph'

function tool(name: string) {
  const found = ALL_TOOLS.find((candidate) => candidate.name === name)
  if (!found) throw new Error(`no tool ${name}`)
  return found
}

describe('project memory tools', () => {
  test('the built-in agent has both', () => {
    const names = CORE_TOOLS.map((candidate) => candidate.name)
    expect(names).toContain('get_project_memory')
    expect(names).toContain('update_project_memory')
  })

  test('an agent writes the brief, rules and a decision, and reads them back', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    figma.commentAuthorName = 'Claude'
    const empty = await tool('get_project_memory').execute(figma, {})
    expect(empty).toMatchObject({ memory: '' })

    const written = await tool('update_project_memory').execute(figma, {
      brief: { audience: 'Bike shops' },
      add_rules: ['Never a purple gradient', 'never a purple gradient'],
      decision: { title: 'Hero', chosen: 'Photo hero', why: 'Shows the shop' }
    })
    expect(written).toMatchObject({
      rules_added: ['Never a purple gradient'],
      rules: 1,
      decisions: 1
    })
    const memory = projectMemoryOf(graph)
    expect(memory.brief.audience).toBe('Bike shops')
    expect(memory.decisions[0]).toMatchObject({
      source: 'agent',
      by: 'Claude',
      why: 'Shows the shop'
    })

    const read = await tool('get_project_memory').execute(figma, {})
    const text = read && typeof read === 'object' && 'memory' in read ? String(read.memory) : ''
    expect(text).toContain('Never a purple gradient')
    expect(text).toContain('Photo hero')
  })

  test('an agent writes the plan of pages whole, and one that stays keeps its id', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const update = tool('update_project_memory')
    await update.execute(figma, { kind: 'website', pages: [{ name: 'Home', sections: ['Hero'] }] })
    const [home] = projectMemoryOf(graph).pages
    const written = await update.execute(figma, {
      pages: [
        { name: 'About', sections: [] },
        { name: 'Home', sections: ['Hero', 'Footer'] }
      ]
    })
    expect(written).toMatchObject({ pages: 2 })
    const memory = projectMemoryOf(graph)
    expect(memory.kind).toBe('website')
    expect(memory.pages.map(({ name }) => name)).toEqual(['About', 'Home'])
    expect(memory.pages[1]?.id).toBe(home?.id ?? '')
  })

  test('usage is written only for a component', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const frame = figma.createFrame()
    const component = figma.createComponent()
    const refused = await tool('update_project_memory').execute(figma, {
      component_usage: { component_id: frame.id, when: 'Never' }
    })
    expect(refused).toHaveProperty('error')
    await tool('update_project_memory').execute(figma, {
      component_usage: { component_id: component.id, when: 'The main action' }
    })
    expect(projectMemoryOf(graph).components[component.id]?.when).toBe('The main action')
  })
})
