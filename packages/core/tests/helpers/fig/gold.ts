import { materializeDocument, parseFigBuffer } from '@kalka/fig'

import { readFixtureArrayBuffer } from './fixtures'

/** The input in `gold-preview.fig`, a real file: a field with three badges as its tags. */
export const GOLD_INPUT = '1:3503'

/** Reads a file at once, with the properties that nothing in it resolves. */
export function openWhole(file: ArrayBuffer) {
  const { nodeChanges, blobs, images } = parseFigBuffer(file)
  const unresolved: unknown[] = []
  const opened = materializeDocument(nodeChanges, blobs, {
    images: new Map(images),
    derivedBounds: true,
    onUnresolvedProperty: (property) => void unresolved.push(property)
  })
  return { ...opened, unresolved }
}

export function openGold() {
  const opened = openWhole(readFixtureArrayBuffer('gold-preview.fig'))
  const input = opened.graph.getNode(opened.sources.get(GOLD_INPUT) ?? '')
  if (!input) throw new Error('The file has no input')
  return { ...opened, input }
}
