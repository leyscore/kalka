import { describe, expect, test } from 'bun:test'

import { ALL_TOOLS } from '@kalka/core'

import { Workbench } from '#tests/helpers/workbench'

interface Branch {
  id: string
  type: string
  children?: Branch[]
}

interface PageTree {
  page: string
  children: Branch[]
}

describe('the tools that MCP serves', () => {
  test('each has its own name, a description and something to run', () => {
    expect(new Set(ALL_TOOLS.map(({ name }) => name)).size).toBe(ALL_TOOLS.length)
    for (const { name, description, execute } of ALL_TOOLS) {
      expect(name).toBeString()
      expect(description).toBeString()
      expect(execute).toBeFunction()
    }
  })

  test('an empty document has one page with no layers', () => {
    const bench = new Workbench()

    expect(bench.run<PageTree>('get_page_tree')).toMatchObject({ page: 'Page 1', children: [] })
    const { pages } = bench.run<{ pages: Array<{ name: string }> }>('list_pages')
    expect(pages.map(({ name }) => name)).toEqual(['Page 1'])
  })

  test('a layer that does not exist is an answer, not a crash', () => {
    const { error } = new Workbench().run<{ error: string }>('get_node', { id: 'nonexistent' })
    expect(error).toContain('not found')
  })

  test('a .fig file can be opened and searched', async () => {
    const bench = await Workbench.open('tests/fixtures/gold-preview.fig')

    expect(bench.run<{ pages: unknown[] }>('list_pages').pages).not.toBeEmpty()
    const instances = bench.run<{ count: number }>('find_nodes', { type: 'INSTANCE' })
    expect(instances.count).toBeGreaterThan(0)
  })
})

describe('get_page_tree', () => {
  function cardBesideDivider() {
    const bench = new Workbench()
    const card = bench.draw('FRAME', { name: 'Card', width: 400, height: 400 })
    const title = bench.draw('TEXT', { name: 'Title', parent_id: card })
    const divider = bench.draw('RECTANGLE', { name: 'Divider' })
    return { bench, card, title, divider }
  }

  const ids = (branches: Branch[] = []) => branches.map(({ id }) => id)

  test('nests a layer under the parent it was created in', () => {
    const { bench, card, title, divider } = cardBesideDivider()
    const { children } = bench.run<PageTree>('get_page_tree')

    expect(ids(children)).toEqual([card, divider])
    expect(ids(children[0].children)).toEqual([title])
  })

  test('stops at the depth asked for', () => {
    const { bench, card } = cardBesideDivider()
    const { children } = bench.run<PageTree>('get_page_tree', { depth: 1 })

    expect(children[0].id).toBe(card)
    expect(children[0].children).toBeUndefined()
  })

  test('starts from the layer asked for', () => {
    const { bench, card, title } = cardBesideDivider()
    const answer = bench.run<{ root: string; tree: Branch }>('get_page_tree', { root_id: card })

    expect(answer.root).toBe(card)
    expect(ids(answer.tree.children)).toEqual([title])
  })

  test('keeps the parents of the types asked for, and drops the rest', () => {
    const { bench, card } = cardBesideDivider()
    const { children } = bench.run<PageTree>('get_page_tree', { node_types: ['TEXT'] })

    expect(ids(children)).toEqual([card])
    expect(children[0].children?.map(({ type }) => type)).toEqual(['TEXT'])
  })
})

describe('changing a document', () => {
  test('create_shape places a named frame', () => {
    const bench = new Workbench()
    const box = { x: 10, y: 20, width: 300, height: 200 }
    const answer = bench.run<{ id: string }>('create_shape', {
      type: 'FRAME',
      name: 'Hero',
      ...box
    })

    expect(answer).toMatchObject({ type: 'FRAME', name: 'Hero' })
    const { x, y, width, height } = bench.layer(answer.id)
    expect({ x, y, width, height }).toEqual(box)
  })

  test('set_fill leaves a single fill of the color', () => {
    const bench = new Workbench()
    const id = bench.draw('RECTANGLE')
    bench.run('set_fill', { id, color: '#ff0000' })

    const { fills } = bench.layer(id)
    expect(fills).toHaveLength(1)
    const { r, g, b } = fills[0].color
    expect([r, g, b].map((channel) => Math.round(channel * 255))).toEqual([255, 0, 0])
  })

  test('set_layout gives a frame its direction, spacing and padding', () => {
    const bench = new Workbench()
    const id = bench.draw('FRAME')
    bench.run('set_layout', { id, direction: 'VERTICAL', spacing: 16, padding: 24 })

    const { layoutMode, itemSpacing, paddingTop, paddingLeft } = bench.layer(id)
    expect({ layoutMode, itemSpacing, paddingTop, paddingLeft }).toEqual({
      layoutMode: 'VERTICAL',
      itemSpacing: 16,
      paddingTop: 24,
      paddingLeft: 24
    })
  })

  test('update_node changes the fields given and lists them', () => {
    const bench = new Workbench()
    const id = bench.draw('RECTANGLE', { name: 'Before' })
    const { updated } = bench.run<{ updated: string[] }>('update_node', {
      id,
      name: 'After',
      x: 50,
      opacity: 0.5,
      corner_radius: 8
    })

    expect(updated).toEqual(expect.arrayContaining(['name', 'x', 'opacity', 'cornerRadius']))
    const { name, x, opacity, cornerRadius } = bench.layer(id)
    expect([name, x, opacity, cornerRadius]).toEqual(['After', 50, 0.5, 8])
  })

  test('clone_node makes a second layer of the same size', () => {
    const bench = new Workbench()
    const original = bench.draw('RECTANGLE', { x: 10, y: 20, height: 50 })
    const { id } = bench.run<{ id: string }>('clone_node', { id: original })

    expect(id).not.toBe(original)
    const { width, height } = bench.layer(id)
    expect([width, height]).toEqual([100, 50])
  })

  test('delete_node takes the layer out of the document', () => {
    const bench = new Workbench()
    const id = bench.draw('RECTANGLE')
    bench.run('delete_node', { id })

    expect(bench.figma.getNodeById(id)).toBeNull()
  })

  test('find_nodes counts only the type asked for', () => {
    const bench = new Workbench()
    for (const type of ['FRAME', 'RECTANGLE', 'FRAME']) bench.draw(type)

    expect(bench.run<{ count: number }>('find_nodes', { type: 'FRAME' }).count).toBe(2)
  })
})
