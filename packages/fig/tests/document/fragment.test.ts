import { describe, expect, test } from 'bun:test'

import { normalizeFigFragment } from '#fig/document/fragment'

import { materializeDocument, materializeFigFragment } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

// What is copied in Figma are records with ids of the file they came from, from 0 on. They are put
// in a document and a page made for them.

const guid = (localID: number) => ({ sessionID: 0, localID })
const under = (localID: number) => ({ parentIndex: { guid: guid(localID), position: '!' } })
const DETACH = { missingComponent: 'detach-empty' } as const

/** An instance of a component that was not copied with it. */
const orphan = (fields: NodeChange = {}): NodeChange => ({
  guid: guid(2),
  type: 'INSTANCE',
  name: 'Orphan',
  size: { x: 120, y: 40 },
  symbolData: { symbolID: guid(99) },
  ...fields
})

test('copied layers go on a page whose id none of them has', () => {
  const copied: NodeChange[] = [{ guid: guid(0), type: 'FRAME', name: 'Card', ...under(99) }]
  const asCopied = structuredClone(copied)
  const records = normalizeFigFragment(copied)
  const ids = records.map((record) => record.guid && guidToString(record.guid))
  expect(new Set(ids).size).toBe(3)

  const { graph } = materializeDocument(records)
  const [page] = graph.getPages()
  expect(graph.getChildren(page.id).map(({ name }) => name)).toEqual(['Card'])
  expect(copied).toEqual(asCopied)
})

test('layers with one id between them are refused', () => {
  const twice: NodeChange = { guid: guid(1), type: 'FRAME' }
  expect(() => normalizeFigFragment([twice, structuredClone(twice)])).toThrow('Duplicate')
})

describe('an instance copied without its component', () => {
  test('is refused, or an empty frame when asked for', () => {
    expect(() => normalizeFigFragment([orphan()])).toThrow('Missing fragment component')

    const frame = normalizeFigFragment([orphan()], DETACH).find(({ name }) => name === 'Orphan')
    expect(frame).toMatchObject({ type: 'FRAME', size: { x: 120, y: 40 } })
    expect(frame?.symbolData).toBeUndefined()
  })

  test('is refused all the same if something would be lost with it', () => {
    const text: NodeChange = { guid: guid(3), type: 'TEXT', ...under(2) }
    expect(() => normalizeFigFragment([orphan(), text], DETACH)).toThrow(
      'Missing fragment component'
    )
    const symbolData = {
      symbolID: guid(99),
      symbolOverrides: [{ guidPath: { guids: [guid(100)] }, visible: false }]
    }
    expect(() => materializeFigFragment([orphan({ symbolData })], [], DETACH)).toThrow(
      'Missing fragment component'
    )
  })

  test('is not one of the page made for it, whatever its id', () => {
    const ofFirst = orphan({ symbolData: { symbolID: guid(0) } })
    expect(() => materializeFigFragment([ofFirst])).toThrow('Missing fragment component 0:0')
  })
})

test('a component copied for its instance comes along on a hidden page', () => {
  const { graph, rootIds, dependencyPageIds } = materializeFigFragment([
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', ...under(0) },
    { guid: guid(2), type: 'CANVAS', internalOnly: true, ...under(0) },
    { guid: guid(3), type: 'SYMBOL', name: 'Button', ...under(2) },
    { guid: guid(4), type: 'RECTANGLE', name: 'Body', size: { x: 20, y: 10 }, ...under(3) },
    { guid: guid(5), type: 'INSTANCE', symbolData: { symbolID: guid(3) }, ...under(1) }
  ])
  const [placed] = rootIds.map((id) => graph.getNode(id))
  const [component] = dependencyPageIds.flatMap((id) => graph.getChildren(id))
  expect([rootIds.length, dependencyPageIds.length]).toEqual([1, 1])
  expect(component).toMatchObject({ type: 'COMPONENT', name: 'Button' })
  expect(placed).toMatchObject({ type: 'INSTANCE', componentId: component.id })
  expect(graph.getChildren(rootIds[0]).map(({ name }) => name)).toEqual(['Body'])
})
