import { expect, test } from 'bun:test'

import { unzipSync } from 'fflate'

import { buildFigFile } from '../src/handlers/fig'

test('a .fig keeps the comment on its canvas, and unzips as before', () => {
  const canvasComment = 'about the canvas'
  const file = buildFigFile({
    schemaDeflated: [1, 2],
    kiwiData: [3],
    thumbnailPng: [4],
    metaJson: '{}',
    images: [{ name: 'images/a', data: [5] }],
    canvasComment
  })
  const files = unzipSync(file)
  expect(Object.keys(files)).toEqual(['canvas.fig', 'thumbnail.png', 'meta.json', 'images/a'])
  expect([...files['images/a']]).toEqual([5])
  // In the zip's directory, a file's comment follows its name.
  expect(new TextDecoder().decode(file)).toContain(`canvas.fig${canvasComment}`)
})
