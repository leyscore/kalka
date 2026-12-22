import { expect, test } from 'bun:test'

import { figmaNodesBounds, type NodeChange } from '@kalka/core'

const guid = (localID: number) => ({ sessionID: 0, localID })

/** A record on the page, with a box when it is something to look at. */
function record(localID: number, type: string, box?: [x: number, y: number, w: number, h: number]) {
  const parentIndex = { guid: guid(1), position: String.fromCodePoint(33 + localID) }
  const base = { guid: guid(localID), parentIndex, type, name: `${type} ${localID}` }
  if (!box) return base as NodeChange
  const [m02, m12, x, y] = box
  const transform = { m00: 1, m01: 0, m02, m10: 0, m11: 1, m12 }
  return { ...base, size: { x, y }, transform } as NodeChange
}

const DOCUMENT = { guid: guid(0), type: 'DOCUMENT', name: 'Doc' } as NodeChange
const PAGE = {
  ...record(1, 'CANVAS'),
  parentIndex: { guid: guid(0), position: '!' }
} as NodeChange

test.each([
  ['no record', [], null],
  ['an empty page', [DOCUMENT, PAGE], null],
  [
    'layers apart',
    [
      DOCUMENT,
      PAGE,
      record(10, 'FRAME', [500, 300, 200, 100]),
      record(11, 'RECTANGLE', [800, 400, 50, 50])
    ],
    { x: 500, y: 300, w: 350, h: 150 }
  ],
  [
    'a layer next to variables, which take no room',
    [DOCUMENT, PAGE, record(2, 'VARIABLE_SET'), record(10, 'FRAME', [18000, 45000, 300, 200])],
    { x: 18000, y: 45000, w: 300, h: 200 }
  ]
])('the box of %s', (_name, records, bounds) => {
  expect(figmaNodesBounds(records)).toEqual(bounds)
})
