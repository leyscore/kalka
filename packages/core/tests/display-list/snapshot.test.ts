import { describe, expect, test } from 'bun:test'

import { captured, type TestBox } from '#core-tests/display-list/capture'

import { OWN_BACKGROUND_ATTR } from '@kalka/scene-graph'

import { displayListFromSnapshot, type DisplayOp, type DisplayRect } from '#core/display-list'

const PAGE: TestBox[] = [
  { name: 'HTML', parent: -1, bounds: [0, 0, 200, 100] },
  {
    name: 'BODY',
    parent: 0,
    bounds: [0, 0, 200, 100],
    styles: { 'background-color': 'rgb(255, 255, 255)' }
  }
]

function listOf(boxes: TestBox[]) {
  return displayListFromSnapshot(captured([...PAGE, ...boxes]), { width: 200, height: 100 })
}

function kinds(ops: DisplayOp[]): string[] {
  return ops.map((op) => op.op)
}

describe('displayListFromSnapshot', () => {
  test('leaves the page background out and fills a box with its color and corners', () => {
    const list = listOf([
      {
        name: 'DIV',
        parent: 1,
        bounds: [10, 20, 100, 50],
        styles: {
          'background-color': 'rgb(255, 0, 0)',
          'border-top-left-radius': '8px',
          'border-top-right-radius': '8px',
          'border-bottom-right-radius': '8px',
          'border-bottom-left-radius': '8px'
        }
      }
    ])
    expect(list.unsupported).toEqual([])
    expect(list.ops).toEqual([
      { op: 'fill', rect: [10, 20, 100, 50], radii: [8, 8, 8, 8, 8, 8, 8, 8], paint: [1, 0, 0, 1] }
    ])
  })

  test('draws boxes in paint order, not tree order', () => {
    const list = listOf([
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 0, 10, 10],
        order: 9,
        styles: { 'background-color': 'rgb(255, 0, 0)' }
      },
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 0, 20, 20],
        order: 5,
        styles: { 'background-color': 'rgb(0, 0, 255)' }
      }
    ])
    expect(list.ops.map((op) => (op.op === 'fill' ? op.rect[2] : 0))).toEqual([20, 10])
  })

  test('draws a layer own outline after what the layer holds, inside its corners', () => {
    const list = listOf([
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 0, 100, 50],
        order: 3,
        styles: {
          'background-color': 'rgb(255, 255, 255)',
          'outline-style': 'solid',
          'outline-width': '2px',
          'outline-color': 'rgb(0, 0, 0)',
          'outline-offset': '-2px'
        }
      },
      {
        name: 'SPAN',
        parent: 2,
        bounds: [5, 5, 20, 10],
        order: 3,
        styles: { 'background-color': 'rgb(0, 255, 0)' }
      }
    ])
    expect(kinds(list.ops)).toEqual(['fill', 'fill', 'ring'])
    expect(list.ops[2]).toMatchObject({ outer: [0, 0, 100, 50], inner: [2, 2, 96, 46] })
  })

  test('clips what a box holds to its padding box, and closes the clip after', () => {
    const list = listOf([
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 0, 100, 50],
        order: 2,
        styles: { 'overflow-x': 'hidden', 'overflow-y': 'hidden', position: 'relative' }
      },
      {
        name: 'DIV',
        parent: 2,
        bounds: [50, 0, 100, 50],
        order: 3,
        styles: { 'background-color': 'rgb(255, 0, 0)', position: 'absolute' }
      },
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 60, 10, 10],
        order: 4,
        styles: { 'background-color': 'rgb(0, 0, 255)' }
      }
    ])
    expect(kinds(list.ops)).toEqual(['clip', 'fill', 'restore', 'fill'])
    expect(list.ops[0]).toMatchObject({ rect: [0, 0, 100, 50] })
  })

  test('an absolutely placed box escapes the clip of an ancestor that does not contain it', () => {
    const list = listOf([
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 0, 100, 50],
        order: 2,
        styles: { 'overflow-x': 'hidden', 'overflow-y': 'hidden' }
      },
      {
        name: 'DIV',
        parent: 2,
        bounds: [50, 0, 100, 50],
        order: 3,
        styles: { 'background-color': 'rgb(255, 0, 0)', position: 'absolute' }
      }
    ])
    expect(kinds(list.ops)).toEqual(['fill'])
  })

  test('fades a box and what it holds as one group', () => {
    const list = listOf([
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 0, 100, 50],
        order: 2,
        styles: { opacity: '0.5', 'background-color': 'rgb(255, 0, 0)' }
      },
      {
        name: 'DIV',
        parent: 2,
        bounds: [0, 0, 10, 10],
        order: 2,
        styles: { 'background-color': 'rgb(0, 0, 255)' }
      }
    ])
    expect(kinds(list.ops)).toEqual(['group', 'fill', 'fill', 'restore'])
    expect(list.ops[0]).toEqual({ op: 'group', opacity: 0.5 })
  })

  test('gives one text operation a line, in its parent style', () => {
    const list = listOf([
      {
        name: 'SPAN',
        parent: 1,
        bounds: [10, 10, 80, 34],
        styles: { 'font-weight': '700', color: 'rgb(0, 0, 255)' }
      },
      {
        name: '#text',
        parent: 2,
        bounds: [10, 10, 80, 34],
        text: 'Hello brave world',
        styles: { 'font-weight': '700', color: 'rgb(0, 0, 255)', 'font-size': '14px' },
        lines: [
          { bounds: [10, 10, 70.5, 17], start: 0, length: 12 },
          { bounds: [10, 27, 40, 17], start: 12, length: 5 }
        ]
      }
    ])
    expect(list.fonts).toEqual([{ families: ['Inter'], weight: 700, italic: false }])
    expect(list.ops).toEqual([
      {
        op: 'text',
        x: 10,
        top: 10,
        width: 70.5,
        height: 17,
        text: 'Hello brave ',
        font: 0,
        size: 14,
        color: [0, 0, 1, 1]
      },
      {
        op: 'text',
        x: 10,
        top: 27,
        width: 40,
        height: 17,
        text: 'world',
        font: 0,
        size: 14,
        color: [0, 0, 1, 1]
      }
    ])
  })

  test('names what it cannot describe', () => {
    const list = listOf([
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 0, 10, 10],
        styles: { filter: 'blur(4px)', 'mix-blend-mode': 'multiply' }
      },
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 0, 10, 10],
        styles: { transform: 'matrix(0.7, 0.7, -0.7, 0.7, 0, 0)' }
      },
      {
        name: 'DIV',
        parent: 1,
        bounds: [0, 0, 10, 10],
        styles: { transform: 'matrix(1, 0, 0, 1, 12, 4)' }
      },
      { name: 'svg', parent: 1, bounds: [0, 0, 10, 10] }
    ])
    expect(list.unsupported).toEqual(['filter', 'mix-blend-mode', 'svg', 'transform'])
  })

  test('places an image in its content box with its fit', () => {
    const list = listOf([
      {
        name: 'IMG',
        parent: 1,
        bounds: [0, 0, 100, 50],
        attributes: { src: 'data:image/png;base64,AAAA' },
        styles: { 'object-fit': 'cover', 'object-position': '50% 50%' }
      }
    ])
    expect(list.images).toEqual(['data:image/png;base64,AAAA'])
    expect(list.ops).toEqual([
      { op: 'image', rect: [0, 0, 100, 50], radii: undefined, image: 0, fit: 'cover' }
    ])
  })
})

describe('the background of a page drawn from its code', () => {
  const RED = 'rgb(255, 0, 0)'
  const BLUE = 'rgb(0, 0, 255)'
  const PAGE_RECT: DisplayRect = [0, 0, 200, 100]

  function pageOf(
    html: TestBox['styles'],
    body: TestBox['styles'],
    bounds: { html?: TestBox['bounds']; body?: TestBox['bounds'] } = {}
  ) {
    const boxes: TestBox[] = [
      {
        name: 'HTML',
        parent: -1,
        bounds: bounds.html ?? [0, 0, 200, 100],
        styles: html,
        attributes: { [OWN_BACKGROUND_ATTR]: '' }
      },
      { name: 'BODY', parent: 0, bounds: bounds.body ?? [0, 0, 200, 100], styles: body }
    ]
    return displayListFromSnapshot(captured(boxes), { width: 200, height: 100 })
  }

  test('covers the page with that of the body, past its margins', () => {
    const list = pageOf({}, { 'background-color': RED }, { body: [20, 20, 160, 40] })
    expect(list.ops).toEqual([
      { op: 'fill', rect: PAGE_RECT, radii: undefined, paint: [1, 0, 0, 1] }
    ])
  })

  test('covers the page with that of the html, the body keeping its own box', () => {
    const list = pageOf(
      { 'background-color': BLUE },
      { 'background-color': RED },
      { body: [20, 20, 160, 40] }
    )
    expect(list.ops).toEqual([
      { op: 'fill', rect: PAGE_RECT, radii: undefined, paint: [0, 0, 1, 1] },
      { op: 'fill', rect: [20, 20, 160, 40], radii: undefined, paint: [1, 0, 0, 1] }
    ])
  })

  test('keeps a gradient the size of the page, and gives up on one that would repeat', () => {
    const gradient = { 'background-image': 'linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))' }
    const whole = pageOf({}, gradient)
    expect(kinds(whole.ops)).toEqual(['fill'])
    expect(whole.unsupported).toEqual([])
    expect(pageOf({}, gradient, { html: [0, 0, 200, 60] }).unsupported).toEqual(['background-size'])
  })

  test('gives up on an image, which a list does not place', () => {
    expect(pageOf({}, { 'background-image': 'url("data:,")' }).unsupported).toEqual([
      'background-image'
    ])
  })

  test('draws the border of the body around it, and nothing for a body without a background', () => {
    const border = Object.fromEntries(
      ['top', 'right', 'bottom', 'left'].flatMap((side) => [
        [`border-${side}-width`, '2px'],
        [`border-${side}-style`, 'solid'],
        [`border-${side}-color`, BLUE]
      ])
    )
    expect(kinds(pageOf({}, border).ops)).toEqual(['ring'])
    expect(pageOf({}, {}).ops).toEqual([])
  })
})
