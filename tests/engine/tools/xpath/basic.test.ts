import { describe, expect, test } from 'bun:test'

import { matchByXPath, nodeToXPath, queryByXPath } from '@kalka/core'

import { expectDefined } from '#tests/helpers/assert'
import { Workbench } from '#tests/helpers/workbench'

describe('queryByXPath', () => {
  const { graph } = page()
  const found = async (
    ...query: [selector: string, options?: Parameters<typeof queryByXPath>[2]]
  ) => (await queryByXPath(graph, ...query)).map(({ name }) => name)

  /** A container with a text in it, two rectangles and a text beside it, and a second page. */
  function page() {
    const bench = new Workbench()
    bench.add('TEXT', { name: 'Inside' }, bench.add('FRAME', { name: 'Container', width: 400 }))
    bench.add('RECTANGLE', { name: 'Small', width: 50 })
    bench.add('RECTANGLE', { name: 'Big', width: 300 })
    bench.add('TEXT', { name: 'Outside' })
    bench.add('RECTANGLE', { name: 'Elsewhere' }, bench.graph.addPage('Page 2').id)
    return bench
  }

  test.each([
    ['a type', '//RECTANGLE', ['Small', 'Big']],
    ['an attribute', '//RECTANGLE[@width < 200]', ['Small']],
    ['an ancestor', '//FRAME//TEXT', ['Inside']],
    ['nothing there is', '//ELLIPSE', []]
  ])('selects by %s', async (_, selector, names) => {
    expect(await found(selector, { page: 'Page 1' })).toEqual(names)
  })

  test('keeps to the page and the number asked for', async () => {
    expect(await found('//RECTANGLE', { page: 'Page 2' })).toEqual(['Elsewhere'])
    expect(await found('//RECTANGLE', { limit: 1 })).toHaveLength(1)
  })

  test('rejects a selector that makes no sense', async () => {
    expect(await queryByXPath(graph, '///invalid[[[[').catch(() => 'rejected')).toBe('rejected')
  })
})

describe('nodeToXPath', () => {
  test('names each layer on the way down, the only one of its type too', () => {
    const bench = new Workbench()
    const container = bench.add('FRAME', { name: 'Container' })
    const row = bench.add('FRAME', { name: 'Row' }, container)
    const label = bench.add('TEXT', { name: 'Label' }, row)
    const path = (id: string) => nodeToXPath(bench.graph, id)

    expect(path(container)).toBe("//FRAME[@name='Container']")
    expect(path(row)).toBe("//FRAME[@name='Container']/FRAME[@name='Row']")
    expect(path(label)).toBe("//FRAME[@name='Container']/FRAME[@name='Row']/TEXT[@name='Label']")
  })

  test('numbers siblings that share a name', () => {
    const bench = new Workbench()
    const twins = ['Item', 'Item'].map((name) => bench.add('RECTANGLE', { name }))
    const paths = twins.map((id) => nodeToXPath(bench.graph, id))
    expect(paths).toEqual(['//RECTANGLE[1]', '//RECTANGLE[2]'])
  })

  test('quotes a name with an apostrophe the other way', () => {
    const bench = new Workbench()
    const id = bench.add('RECTANGLE', { name: "it's a test" })
    expect(nodeToXPath(bench.graph, id)).toBe('//RECTANGLE[@name="it\'s a test"]')
  })

  test('has no path to a layer that does not exist', () => {
    expect(nodeToXPath(new Workbench().graph, 'nonexistent')).toBeNull()
  })

  test('leads back to the layer', async () => {
    const bench = new Workbench()
    const id = bench.add('RECTANGLE', { name: 'Button' }, bench.add('FRAME', { name: 'Sidebar' }))
    const path = expectDefined(nodeToXPath(bench.graph, id), 'path to the button')
    expect((await queryByXPath(bench.graph, path)).map((node) => node.id)).toEqual([id])
  })
})

test('matchByXPath tells whether a condition holds for a layer', async () => {
  const bench = new Workbench()
  const matches = (name: string) =>
    matchByXPath(bench.graph, '@name = "Header"', bench.stored(bench.add('RECTANGLE', { name })))
  expect(await matches('Header')).toBe(true)
  expect(await matches('Other')).toBe(false)
})
