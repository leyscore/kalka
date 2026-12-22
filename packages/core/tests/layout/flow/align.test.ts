import { describe, expect, test } from 'bun:test'

import { layOut, type Box } from '#core-tests/helpers/laid-out'

const COLUMN = { layoutMode: 'VERTICAL' } as const
const DOT: Box = [20, 20]

describe('along a frame', () => {
  test.each([
    ['MIN', 0],
    ['CENTER', 140],
    ['MAX', 280]
  ] as const)('%s puts its layers at %d', (primaryAxisAlign, start) => {
    expect(layOut([300, 50, { primaryAxisAlign }], [DOT]).places).toEqual([[start, 0, 20, 20]])
    expect(layOut([50, 300, { ...COLUMN, primaryAxisAlign }], [DOT]).places).toEqual([
      [0, start, 20, 20]
    ])
  })

  test('SPACE_BETWEEN shares the free space, whatever the item spacing', () => {
    const spread = { primaryAxisAlign: 'SPACE_BETWEEN', itemSpacing: 24 } as const
    const across = layOut([300, 50, spread], [DOT, DOT, DOT])
    expect(across.places.map(([x]) => x)).toEqual([0, 140, 280])
    const down = layOut([50, 300, { ...COLUMN, ...spread }], [DOT, DOT, DOT])
    expect(down.places.map(([, y]) => y)).toEqual([0, 140, 280])
  })
})

describe('across a frame', () => {
  const ALIGNMENTS = [
    ['MIN', 0, 20],
    ['CENTER', 40, 20],
    ['MAX', 80, 20],
    ['STRETCH', 0, 100]
  ] as const

  test.each(ALIGNMENTS)('%s puts its layers at %d, %d long', (counterAxisAlign, start, length) => {
    expect(layOut([300, 100, { counterAxisAlign }], [DOT]).places).toEqual([[0, start, 20, length]])
    expect(layOut([100, 300, { ...COLUMN, counterAxisAlign }], [DOT]).places).toEqual([
      [start, 0, length, 20]
    ])
  })

  test.each(ALIGNMENTS)('a layer can be %s on its own', (layoutAlignSelf, start, length) => {
    const others = layoutAlignSelf === 'MIN' ? 'STRETCH' : 'MIN'
    const boxes: Box[] = [[20, 20, { layoutAlignSelf }], DOT]
    const other = others === 'STRETCH' ? 100 : 20
    expect(layOut([300, 100, { counterAxisAlign: others }], boxes).places).toEqual([
      [0, start, 20, length],
      [20, 0, 20, other]
    ])
    expect(layOut([100, 300, { ...COLUMN, counterAxisAlign: others }], boxes).places).toEqual([
      [start, 0, length, 20],
      [0, 20, other, 20]
    ])
  })
})
