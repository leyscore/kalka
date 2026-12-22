import { expect, test } from 'bun:test'

import { applyStyleRefsToRecord } from '#fig/node-change/style/refs'

import type { NodeChange, Paint } from '@kalka/kiwi/fig/codec'

const paint = (r: number): Paint => ({ type: 'SOLID', color: { r, g: 0, b: 0, a: 1 } })
const guid = (localID: number) => ({ guid: { sessionID: 1, localID } })

const styles = new Map<string, NodeChange>([
  ['1:1', { type: 'RECTANGLE', styleType: 'FILL', fillPaints: [paint(1)] }],
  ['1:2', { type: 'RECTANGLE', styleType: 'EFFECT', effects: [{ type: 'GRAIN' }] }],
  ['1:3', { type: 'TEXT', styleType: 'TEXT', fontSize: 30 }]
])

test('a record takes the fields of each style it names', () => {
  const record: NodeChange = {
    styleIdForFill: guid(1),
    styleIdForStrokeFill: guid(1),
    styleIdForEffect: guid(2),
    styleIdForText: guid(3),
    fontSize: 12,
    textDecoration: 'UNDERLINE',
    textData: {
      characters: 'Ab',
      styleOverrideTable: [{ styleIdForFill: guid(1), styleIdForText: guid(3) }]
    }
  }
  applyStyleRefsToRecord(styles, record)

  expect(record).toMatchObject({
    fillPaints: [paint(1)],
    strokePaints: [paint(1)],
    effects: [{ type: 'GRAIN' }],
    fontSize: 30
  })
  // A text style without a decoration takes the layer's away; a range keeps its own size.
  expect(record.textDecoration).toBeUndefined()
  expect(record.textData?.styleOverrideTable).toEqual([
    { styleIdForFill: guid(1), styleIdForText: guid(3), fillPaints: [paint(1)] }
  ])
})

test('a style of another kind gives nothing', () => {
  const record: NodeChange = { styleIdForFill: guid(2), styleIdForText: guid(1), fontSize: 12 }
  applyStyleRefsToRecord(styles, record)
  expect(record).toEqual({ styleIdForFill: guid(2), styleIdForText: guid(1), fontSize: 12 })
})

test('a library style is found by its version, or else by its key', () => {
  const assets = new Map([
    ['brand', '1:1'],
    ['brand@2', '1:4']
  ])
  const withNewer = new Map(styles).set('1:4', { styleType: 'FILL', fillPaints: [paint(0.5)] })
  const fillOf = (version?: string) => {
    const record: NodeChange = { styleIdForFill: { assetRef: { key: 'brand', version } } }
    applyStyleRefsToRecord(withNewer, record, assets)
    return record.fillPaints
  }
  expect(fillOf('2')).toEqual([paint(0.5)])
  expect(fillOf('9')).toEqual([paint(1)])
  expect(fillOf()).toEqual([paint(1)])
})
