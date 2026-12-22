import { describe, expect, test } from 'bun:test'

import { compact } from 'es-toolkit/array'

import { extractSVGContent } from '#core/icons/svg'

const RED = '<rect width="40" height="40" fill="red"'

/** Each path drawn, as where its data starts and what moves it. */
function drawn(svg: string): string[] {
  return extractSVGContent(svg).paths.map(({ d, transform }) =>
    compact([d.slice(0, d.indexOf('H')), transform]).join(' ')
  )
}

/** How many shapes clip each path; null for a path without a clip. */
function clipShapes(svg: string) {
  return extractSVGContent(svg).paths.map(({ clipPaths }) => clipPaths?.map((c) => c.paths.length))
}

describe('clips that refer to themselves', () => {
  const HALF = '<rect width="20" height="40"/>'

  test.each([
    [
      'by a shape inside',
      `<clipPath id="a"><rect width="20" height="40" clip-path="url(#a)"/></clipPath>`
    ],
    ['directly', `<clipPath id="a" clip-path="url(#a)">${HALF}</clipPath>`],
    [
      'through another',
      `<clipPath id="a" clip-path="url(#b)">${HALF}</clipPath>
       <clipPath id="b" clip-path="url(#a)">${HALF}</clipPath>`
    ]
  ])('%s still clip with their own shapes', (_, clip) => {
    expect(clipShapes(`${clip}${RED} clip-path="url(#a)"/>`)).toEqual([[1]])
  })

  test('through the shape they clip take that shape', () => {
    const svg = `<clipPath id="a"><use href="#r"/></clipPath>${RED} id="r" clip-path="url(#a)"/>`
    expect(clipShapes(svg)).toEqual([[1]])
  })
})

describe('copies that refer to themselves', () => {
  const small = (y: number) => `<rect y="${y}" width="10" height="10"/>`

  test.each([
    ['a group that copies itself', `<g id="a">${small(0)}<use href="#a" x="20"/></g>`, ['M0,0']],
    ['a copy of itself', '<use id="a" href="#a"/>', []],
    [
      'the document in itself',
      `<svg id="a">${small(0)}<g><use href="#a" x="20"/></g></svg>`,
      ['M0,0']
    ],
    [
      'two groups that copy each other',
      `<g id="a">${small(0)}<use href="#b" x="20"/></g>
       <g id="b">${small(20)}<use href="#a" x="10"/></g>`,
      ['M0,0', 'M0,20 translate(20 0)', 'M0,20', 'M0,0 translate(10 0)']
    ]
  ])('draw %s once', (_, svg, expected) => {
    expect(drawn(svg)).toEqual(expected)
  })

  test('end when each doubles the one before', () => {
    const groups = Array.from({ length: 40 }, (_, index) => {
      const copy = `<use href="#g${index - 1}"/>`
      return `<g id="g${index}">${index === 0 ? small(0) : copy + copy}</g>`
    })
    expect(
      extractSVGContent(`<defs>${groups.join('')}</defs><use href="#g39"/>`).paths.length
    ).toBeLessThan(100_001)
  })

  test('one element can still be copied many times', () => {
    const copies = '<use href="#dot"/>'.repeat(3)
    expect(drawn(`<g id="dot">${small(0)}</g><g>${copies}</g>`)).toHaveLength(4)
  })
})

describe('what is only drawn by reference', () => {
  test.each(['defs', 'clipPath', 'marker', 'mask', 'pattern', 'symbol'])(
    '<%s> draws nothing where it stands, nor in a copied symbol',
    (tag) => {
      const hidden = `<${tag} id="h"><rect y="5" width="9" height="9"/></${tag}>`
      const symbol = `<symbol id="s">${hidden}<rect width="9" height="9"/></symbol>`
      expect(drawn(`${hidden}${symbol}<use href="#s"/>`)).toEqual(['M0,0'])
    }
  )

  test('only a symbol can be copied', () => {
    const body = '<rect width="9" height="9"/>'
    expect(drawn(`<symbol id="a">${body}</symbol><use href="#a"/>`)).toEqual(['M0,0'])
    expect(drawn(`<clipPath id="a">${body}</clipPath><use href="#a"/>`)).toEqual([])
  })

  test('text inside a clip is not a text of the drawing', () => {
    const clip = '<clipPath id="a"><text>Hi</text></clipPath>'
    expect(extractSVGContent(`${clip}${RED} clip-path="url(#a)"/>`).texts).toEqual([])
  })
})
