import { deepStrictEqual } from 'node:assert/strict'

import { parsePenFile } from '../dist/index.js'

/** Reads a small document with the built package, colours and paths and components included. */
const graph = parsePenFile(
  JSON.stringify({
    version: '2.17',
    children: [
      { id: 'mark', type: 'path', geometry: 'M0 0L8 0L8 8Z', fill: '#ff0000', reusable: true },
      { id: 'tile', type: 'frame', reusable: true, children: [{ id: 'dot', type: 'ellipse' }] },
      { id: 'use', type: 'ref', ref: 'tile' }
    ]
  })
)
deepStrictEqual(graph.getPages()[0]?.childIds, ['mark', 'tile', 'use'])
deepStrictEqual(graph.getNode('use')?.childIds.length, 1)
