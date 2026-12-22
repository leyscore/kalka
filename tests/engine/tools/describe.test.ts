import { describe, expect, test } from 'bun:test'

import type { Fill, SceneNode, Stroke } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import { Workbench } from '#tests/helpers/workbench'

interface Description {
  visual?: string
  children?: Array<{ summary: string }>
  issues?: Array<{ message: string; severity?: string }>
}

const solid = (color: string, opacity = 1): Fill => ({
  type: 'SOLID',
  color: parseColor(color),
  opacity,
  visible: true
})

test('describe tells of the first stroke that shows, on a layer and from its parent', () => {
  const bench = new Workbench()
  const line = { cap: 'NONE', join: 'MITER', align: 'CENTER', opacity: 1 } as const
  const strokes: Stroke[] = [
    { ...line, type: 'SOLID', color: parseColor('#ff0000'), weight: 4, visible: false },
    { ...line, type: 'SOLID', color: parseColor('#021A3B'), weight: 10.126, visible: true }
  ]
  const frame = bench.add('FRAME', { width: 200, height: 200 })
  const id = bench.add('RECTANGLE', { width: 100, height: 4, fills: [], strokes }, frame)

  const told = '#021A3B 10.13px stroke'
  expect(bench.run<Description>('describe', { id }).visual).toContain(told)
  const [child] = bench.run<Description>('describe', { id: frame }).children ?? []
  expect(child.summary).toContain(told)
})

describe('the contrast of text', () => {
  interface Label extends Partial<SceneNode> {
    text: string
    on?: string
    fillOpacity?: number
  }

  /** What describe has against a label in a filled button. */
  function issues({ text, on = '#FFFFFF', fillOpacity, ...style }: Label) {
    const bench = new Workbench()
    const id = bench.add('FRAME', { name: 'Button', width: 200, height: 60, fills: [solid(on)] })
    const look = { fontSize: 14, fontWeight: 400, fills: [solid(text, fillOpacity)] }
    bench.add('TEXT', { name: 'Label', ...look, ...style }, id)

    const { issues: all = [] } = bench.run<Description>('describe', { id })
    return all.filter(({ message }) => message.startsWith('"Label"'))
  }

  const [GRAY, PALE] = ['#949494', '#B0B0B0']
  const smallPart = [{ start: 0, length: 4, style: { fontSize: 14 } }]
  const largePart = [{ start: 0, length: 4, style: { fontSize: 32 } }]

  test('is an error with the ratio, the threshold and both colors', () => {
    expect(issues({ text: GRAY })).toMatchObject([
      {
        message: '"Label" contrast 3.03:1 is below WCAG AA 4.5:1 (#949494 on #FFFFFF)',
        severity: 'error'
      }
    ])
  })

  test.each<[string, Label]>([
    ['black on white', { text: '#000000' }],
    ['dark on a mid tone', { text: '#14101F', on: '#FF5FA2', fontSize: 17, fontWeight: 700 }],
    ['gray in a large size', { text: GRAY, fontSize: 24 }],
    ['gray in bold, which is large sooner', { text: GRAY, fontSize: 19, fontWeight: 700 }],
    ['large with a larger part', { text: GRAY, fontSize: 24, styleRuns: largePart }],
    ['a color of a variable', { text: GRAY, boundVariables: { 'fills/0/color': 'v1' } }]
  ])('is fine for %s', (_, label) => {
    expect(issues(label)).toEqual([])
  })

  test.each<[string, Label, string]>([
    ['a translucent fill', { text: '#000000', fillOpacity: 0.4 }, '2.84:1 is below WCAG AA 4.5:1'],
    ['a translucent layer', { text: '#000000', opacity: 0.4 }, '2.84:1 is below WCAG AA 4.5:1'],
    ['pale text, however large', { text: PALE, fontSize: 24 }, 'below WCAG AA 3:1'],
    [
      'a small part of a large text',
      { text: GRAY, fontSize: 24, styleRuns: smallPart },
      '3.03:1 is below WCAG AA 4.5:1'
    ]
  ])('is too low for %s', (_, label, told) => {
    expect(issues(label)[0]?.message).toContain(told)
  })
})
