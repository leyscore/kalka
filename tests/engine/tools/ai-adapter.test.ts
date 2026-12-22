import { describe, expect, test } from 'bun:test'

import { tool } from 'ai'

import { ALL_TOOLS, toolsToAI } from '@kalka/core/tools'

import { getTool } from '#tests/helpers/tools'
import { Workbench } from '#tests/helpers/workbench'

type AdapterOptions = Omit<Parameters<typeof toolsToAI>[1], 'getFigma'>

/** The tools of a document as the AI SDK gets them, called as it calls them. */
class Agent {
  readonly bench = new Workbench()
  readonly tools: ReturnType<typeof toolsToAI>

  constructor(options: AdapterOptions = {}, definitions = ALL_TOOLS) {
    this.tools = toolsToAI(definitions, { getFigma: () => this.bench.figma, ...options }, { tool })
  }

  async call(name: string, args: object = {}): Promise<Record<string, unknown>> {
    const { execute } = this.tools[name]
    if (!execute) throw new Error(`${name} has nothing to run`)
    return execute(args as never, { toolCallId: `${name}-call`, messages: [], context: {} })
  }
}

describe('the tools a model is given', () => {
  test('are all of them, each described and ready to run', () => {
    const { tools } = new Agent()
    expect(Object.keys(tools)).toEqual(ALL_TOOLS.map(({ name }) => name))
    for (const { description, execute } of Object.values(tools)) {
      expect(description).not.toBeEmpty()
      expect(execute).toBeFunction()
    }
  })

  test('leave out those that opt out of AI, but not of other interfaces', () => {
    const base = getTool('list_pages')
    const { tools } = new Agent({}, [
      { ...base, name: 'default', exposure: {} },
      { ...base, name: 'hidden', exposure: { ai: false } },
      { ...base, name: 'other-interface', exposure: { webmcp: false, mcp: false } }
    ])
    expect(Object.keys(tools)).toEqual(['default', 'other-interface'])
  })
})

describe('a call from a model', () => {
  test('runs on the document', async () => {
    const agent = new Agent()
    const { bench } = agent
    const box = { x: 10, y: 20, width: 100, height: 50 }
    const drawn = await agent.call('create_shape', { type: 'RECTANGLE', name: 'Bar', ...box })
    expect(drawn).toMatchObject({ type: 'RECTANGLE', name: 'Bar' })

    const id = String(drawn.id)
    await agent.call('set_fill', { id, color: '#00ff00' })
    expect(bench.stored(id)).toMatchObject({ ...box, fills: [{ color: { r: 0, g: 1, b: 0 } }] })
    expect(bench.stored(id).fills).toHaveLength(1)

    await agent.call('delete_node', { id })
    const { error } = await agent.call('get_node', { id })
    expect(error).toContain('not found')
  })

  test('sets up a layout', async () => {
    const agent = new Agent()
    const id = agent.bench.add('FRAME')
    await agent.call('set_layout', { id, direction: 'HORIZONTAL', spacing: 8, padding: 16 })
    expect(agent.bench.stored(id)).toMatchObject({
      layoutMode: 'HORIZONTAL',
      itemSpacing: 8,
      paddingLeft: 16
    })
  })

  test('draws from JSX', async () => {
    const jsx = '<Frame name="Card" w={200} h={100}><Text>Hello</Text></Frame>'
    expect(await new Agent().call('render', { jsx })).toMatchObject({ name: 'Card', type: 'FRAME' })
  })

  test('looks around the page', async () => {
    const agent = new Agent()
    const card = agent.bench.add('FRAME', { name: 'Card' })
    agent.bench.add('RECTANGLE', { name: 'Button' }, card)
    agent.bench.add('RECTANGLE', { name: 'Button Secondary' })
    agent.bench.add('TEXT', { name: 'Label' })

    expect(await agent.call('find_nodes', { name: 'button' })).toMatchObject({ count: 2 })
    const { page, children } = await agent.call('get_page_tree')
    expect(page).toBe('Page 1')
    expect(children).toHaveLength(3)
  })
})

describe('what surrounds a call', () => {
  test('hears of it before and after', async () => {
    const heard: string[] = []
    const agent = new Agent({
      onBeforeExecute: () => heard.push('before'),
      onAfterExecute: () => void heard.push('after')
    })
    await agent.call('list_pages')
    expect(heard).toEqual(['before', 'after'])
  })

  test('hears of the end of a call that fails', async () => {
    let ended = 0
    const agent = new Agent({ onAfterExecute: () => void ended++ })
    const { error } = await agent.call('eval', { code: 'throw new Error("broken script")' })
    expect(error).toContain('broken script')
    expect(ended).toBe(1)
  })

  test('can run it in its own way', async () => {
    const ran: string[] = []
    const agent = new Agent({
      executeTool: async (definition, figma, args) => {
        ran.push(definition.name)
        return definition.execute(figma, args)
      }
    })
    await agent.call('create_shape', { type: 'RECTANGLE' })
    expect(ran).toEqual(['create_shape'])
  })
})
