import { describe, expect, test } from 'bun:test'

import { BLUE, idOf, layer, openLayers, RED, solidPaint } from '#fig-tests/helpers/records'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

const brand = solidPaint({ r: 0.2, g: 0.4, b: 0.9, a: 1 })
const shadow = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 8,
  spread: 0,
  visible: true
} as const
const columns = { pattern: 'COLUMNS', count: 12, gutterSize: 16, visible: true }
const pixels = (value: number) => ({ value, units: 'PIXELS' as const })

const fill = layer('ROUNDED_RECTANGLE', { name: 'Brand', styleType: 'FILL', fillPaints: [brand] })
const body = layer('TEXT', {
  name: 'Body',
  styleType: 'TEXT',
  fontSize: 18,
  fontName: { family: 'Inter', style: 'Bold' },
  lineHeight: pixels(26)
})
const card = layer('ROUNDED_RECTANGLE', { name: 'Card', styleType: 'EFFECT', effects: [shadow] })
const grid = layer('FRAME', { name: 'Grid', styleType: 'GRID', layoutGrids: [columns] })
const styles = [fill, body, card, grid]

const uses = (style: typeof fill) => ({ guid: style.record.guid })

describe('a layer that names a style', () => {
  // What the layer says of its own is out of date: the style wins.
  test.each<[name: string, use: NodeChange, look: object]>([
    [
      'fill',
      { styleIdForFill: uses(fill), fillPaints: [solidPaint(RED)] },
      { fillStyleId: idOf(fill), fills: [brand] }
    ],
    [
      'stroke',
      { styleIdForStrokeFill: uses(fill), strokePaints: [solidPaint(BLUE)] },
      { strokeStyleId: idOf(fill), strokes: [{ color: brand.color }] }
    ],
    [
      'effect',
      { styleIdForEffect: uses(card), effects: [] },
      { effectStyleId: idOf(card), effects: [shadow] }
    ],
    [
      'grid',
      { styleIdForGrid: uses(grid), layoutGrids: [] },
      { gridStyleId: idOf(grid), layoutGrids: [columns] }
    ],
    [
      'text',
      {
        type: 'TEXT',
        styleIdForText: uses(body),
        fontSize: 48,
        fontName: { family: 'Inter', style: 'Thin' },
        textDecoration: 'UNDERLINE'
      },
      {
        textStyleId: idOf(body),
        fontSize: 18,
        fontWeight: 700,
        lineHeight: 26,
        textDecoration: 'NONE'
      }
    ]
  ])('takes its %s from it', (_, use, look) => {
    const target = layer('FRAME', use)
    const { at } = openLayers([...styles, target])

    expect(at(target)).toMatchObject(look)
  })
})

test('styles are kept as layers of their own, out of sight', () => {
  const { graph } = openLayers(styles)
  const kept = [...graph.getAllNodes()].filter(({ sharedStyleType }) => sharedStyleType)

  expect(kept.map(({ name, sharedStyleType }) => [name, sharedStyleType])).toEqual([
    ['Brand', 'FILL'],
    ['Body', 'TEXT'],
    ['Card', 'EFFECT'],
    ['Grid', 'GRID']
  ])
  for (const style of kept) expect(style.internalOnly).toBeTrue()
})

test("a library style is found by its key, in the version named or else the document's own", () => {
  const library = { styleType: 'FILL', key: 'plum' } as const
  const latest = layer('RECTANGLE', { ...library, fillPaints: [brand] })
  const older = layer('RECTANGLE', { ...library, version: '109:20', fillPaints: [solidPaint(RED)] })
  const named = (version?: string) =>
    layer('RECTANGLE', { styleIdForFill: { assetRef: { key: 'plum', version } } })
  const [pinned, floating] = [named('109:20'), named()]
  const { at } = openLayers([latest, older, pinned, floating])

  expect(at(pinned).fills).toEqual([solidPaint(RED)])
  expect(at(floating).fills).toEqual([brand])
})
