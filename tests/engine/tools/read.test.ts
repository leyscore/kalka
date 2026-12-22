import { describe, expect, test } from 'bun:test'

import { DEFAULT_FONT_FAMILY, FigmaAPI, fontManager } from '@kalka/core'

import { getTool, type ToolResult } from '#tests/helpers/tools'
import { Workbench } from '#tests/helpers/workbench'

const names = ({ nodes = [] }: ToolResult) => nodes.map(({ name }) => name)

describe('find_nodes', () => {
  const bench = new Workbench()
  bench.add('RECTANGLE', { name: 'Button Primary' })
  bench.add('RECTANGLE', { name: 'Divider' })
  bench.add('TEXT', { name: 'Label' })

  test('finds a part of a name, whatever its case', () => {
    const found = bench.run<ToolResult>('find_nodes', { name: 'button' })
    expect(found.count).toBe(1)
    expect(names(found)).toEqual(['Button Primary'])
  })

  test('finds a type', () => {
    expect(bench.run('find_nodes', { type: 'RECTANGLE' }).count).toBe(2)
  })
})

describe('query_nodes', () => {
  const bench = new Workbench()
  for (const name of ['Frame A', 'Frame B']) bench.add('FRAME', { name })
  bench.add('RECTANGLE', { name: 'Small', width: 100 })
  bench.add('RECTANGLE', { name: 'Big', width: 400 })
  for (const name of ['Label Primary', 'Title', 'Label Secondary']) bench.add('TEXT', { name })

  const query = (selector: string, options: { limit?: number } = {}, on = bench) =>
    on.run<Promise<ToolResult>>('query_nodes', { selector, ...options })

  test.each([
    ['//FRAME', ['Frame A', 'Frame B']],
    ['//RECTANGLE[@width < 200]', ['Small']],
    ['//TEXT[contains(@name, "Label")]', ['Label Primary', 'Label Secondary']],
    ['//ELLIPSE', []]
  ])('finds what %s selects', async (selector, expected) => {
    const found = await query(selector)
    expect(names(found)).toEqual(expected)
    expect(found.count).toBe(expected.length)
    const type = /[A-Z]+/.exec(selector)?.[0]
    expect(found.nodes?.every((node) => node.type === type)).toBe(true)
  })

  test('stops at the limit', async () => {
    expect((await query('//TEXT', { limit: 2 })).count).toBe(2)
  })

  test('says what is wrong with a selector', async () => {
    expect((await query('///invalid[[[[')).error).toContain('XPath error')
  })

  test('gives the text of text layers only', async () => {
    const { nodes } = await query('//RECTANGLE')
    for (const node of nodes ?? []) expect(node).not.toHaveProperty('text')
  })

  test('reads the text that shows in a frame, in the order of the layers', async () => {
    const page = new Workbench()
    const card = page.add('FRAME')
    const title = page.add('TEXT', { text: 'Balance' }, card)
    page.add('TEXT', { text: 'Draft' }, page.add('FRAME', { visible: false }, card))
    const amount = page.add('TEXT', { text: '$12,450\nAvailable' }, card)
    page.add('TEXT', { text: 'Outside' })

    const shown = "[not(ancestor-or-self::*[@visible='false'])]"
    const { nodes } = await query(`//*[@id='${card}']//TEXT${shown}`, {}, page)
    expect(nodes?.map(({ id, text }) => [id, text])).toEqual([
      [title, 'Balance'],
      [amount, '$12,450\nAvailable']
    ])
  })
})

test('get_font_status lists the layers whose font is missing', () => {
  const bench = new Workbench()
  const [family, style] = ['Unavailable Sans', 'Regular']
  const id = bench.add('TEXT')
  bench.layer(id).fontName = { family, style }

  // Fonts are loaded for the whole process: once any test has loaded the default one, it stands in
  // for the missing family, and until then nothing does.
  const canStandIn = fontManager.loadedFontSource(DEFAULT_FONT_FAMILY, 'Regular') !== null
  const outcome = canStandIn
    ? { status: 'substituted', substituteFamily: DEFAULT_FONT_FAMILY }
    : { status: 'unresolved', substituteFamily: null }
  expect(bench.run('get_font_status')).toMatchObject({
    faithful: false,
    issues: [{ family, style, nodeIds: [id], ...outcome }]
  })
})

test('get_node gives the name and size of a layer', () => {
  const bench = new Workbench()
  const look = { name: 'Banner', width: 100, height: 50 }
  expect(bench.run('get_node', { id: bench.add('RECTANGLE', look) })).toMatchObject(look)
})

test('get_page_tree gives the text of text layers only', () => {
  const bench = new Workbench()
  const root = bench.add('FRAME')
  const id = bench.add('TEXT', { text: 'Saldo disponível' }, root)
  const answer = bench.run('get_page_tree', { root_id: root, node_types: ['TEXT'] })
  expect(answer).toMatchObject({
    root,
    tree: { id: root, children: [{ id, text: 'Saldo disponível' }] }
  })
  expect(answer).not.toHaveProperty('tree.text')
})

describe('pages', () => {
  test('are listed', () => {
    expect(new Workbench().run('list_pages').pages).toHaveLength(1)
  })

  test('become the current one by name', () => {
    const bench = new Workbench()
    bench.graph.addPage('Page 2')
    bench.run('switch_page', { page: 'Page 2' })
    expect(bench.figma.currentPage.name).toBe('Page 2')
  })

  test('stay the current one for calls that share only its id, as over RPC', () => {
    const { graph } = new Workbench()
    let current = graph.getPages()[0].id
    const call = (tool: string, args: object = {}) => {
      const figma = new FigmaAPI(graph)
      figma.currentPage = figma.wrapNode(current)
      const answer = getTool(tool).execute(figma, { ...args })
      current = figma.currentPageId
      return answer
    }
    call('create_page', { name: 'Second' })
    call('switch_page', { page: 'Second' })
    expect(call('get_current_page')).toMatchObject({ name: 'Second' })
  })
})

test('eval gives what a script returns after it changed the document', async () => {
  const bench = new Workbench()
  const code = 'const r = figma.createRectangle(); r.name = "FromEval"; return r.name;'
  expect(await bench.run<unknown>('eval', { code })).toBe('FromEval')
  expect(bench.run('find_nodes', { name: 'FromEval' }).count).toBe(1)
})

describe('get_selection', () => {
  interface Branch {
    name: string
    children?: Branch[]
    childCount?: number
  }

  /** Selects a card that holds a row, which holds a chip, and gives the answer for the card. */
  function selectedCard(args?: { depth: number }): Branch {
    const bench = new Workbench()
    const card = bench.add('FRAME', { name: 'Card' })
    bench.add('RECTANGLE', { name: 'Chip' }, bench.add('FRAME', { name: 'Row' }, card))
    bench.figma.currentPage.selection = [bench.layer(card)]
    return bench.run<{ selection: Branch[] }>('get_selection', args).selection[0]
  }

  test('goes down to the children, and counts theirs', () => {
    const { name, children } = selectedCard()
    expect(name).toBe('Card')
    expect(children).toMatchObject([{ name: 'Row', childCount: 1 }])
  })

  test('goes as deep as it is asked to', () => {
    const alone = selectedCard({ depth: 0 })
    expect(alone.childCount).toBe(1)
    expect(alone.children).toBeUndefined()
    expect(selectedCard({ depth: 2 }).children?.[0].children?.[0].name).toBe('Chip')
  })
})
