import { describe, expect, test } from 'bun:test'

import { Workbench } from '#tests/helpers/workbench'

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

interface Filled {
  imageHash: string
  scaleMode: string
}

/** Fills a new rectangle with the image. */
function fill(options: { scale_mode?: string } = {}) {
  const bench = new Workbench()
  const id = bench.draw('RECTANGLE')
  const image_data = PNG_SIGNATURE.toBase64()
  const answer = bench.run<Filled>('set_image_fill', { id, image_data, ...options })
  return { bench, answer, fills: bench.layer(id).fills }
}

describe('set_image_fill', () => {
  test('fills the layer with the image, which it keeps in the document', () => {
    const { bench, answer, fills } = fill()
    const { imageHash } = answer
    expect(imageHash).not.toBeEmpty()
    expect(fills).toMatchObject([{ type: 'IMAGE', imageHash, imageScaleMode: 'FILL' }])
    expect(answer.scaleMode).toBe('FILL')
    expect(bench.graph.images.get(imageHash)).toEqual(PNG_SIGNATURE)
  })

  test.each(['FILL', 'FIT', 'CROP', 'TILE'])('scales it by %s', (mode) => {
    const { answer, fills } = fill({ scale_mode: mode })
    expect(answer.scaleMode).toBe(mode)
    expect(fills[0].imageScaleMode).toBe(mode as (typeof fills)[0]['imageScaleMode'])
  })

  test('says when there is no such layer', () => {
    const image_data = PNG_SIGNATURE.toBase64()
    const { error } = new Workbench().run('set_image_fill', { id: 'nonexistent', image_data })
    expect(error).toContain('not found')
  })
})
