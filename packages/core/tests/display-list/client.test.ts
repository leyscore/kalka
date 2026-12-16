import { expect, spyOn, test } from 'bun:test'

import { DisplayListRenderer } from '#core/display-list'

/** Enough of a PNG header for the client to estimate the decoded allocation. */
function pngHeader(side: number) {
  const header = new Uint8Array(24)
  header.set([0x89, 0x50, 0x4e, 0x47])
  const view = new DataView(header.buffer)
  view.setUint32(16, side)
  view.setUint32(20, side)
  return header
}

test('releases cold and oversized images after the draw batch and can send them again', () => {
  const url = URL.createObjectURL(
    new Blob(['self.onmessage = () => {}'], { type: 'text/javascript' })
  )
  const worker = new Worker(url)
  const messages = spyOn(worker, 'postMessage').mockImplementation(() => undefined)
  const client = new DisplayListRenderer({ createWorker: () => worker, wasmURL: 'unused' })
  try {
    const image = pngHeader(2500)
    client.addImage('first', image)
    client.addImage('second', image)
    expect(client.hasImage('first')).toBe(true)
    client.addImage('third', image)
    client.addImage('large', pngHeader(8192))
    expect(client.hasImage('second')).toBe(true)
    expect(client.hasImage('large')).toBe(true)
    client.trimImages()
    expect(messages).toHaveBeenCalledWith(
      { type: 'forgetImages', sources: ['second', 'large'] },
      []
    )
    expect(client.hasImage('first')).toBe(true)
    expect(client.hasImage('second')).toBe(false)
    expect(client.hasImage('large')).toBe(false)
    client.addImage('second', image)
    expect(client.hasImage('second')).toBe(true)
  } finally {
    messages.mockRestore()
    client.destroy()
    URL.revokeObjectURL(url)
  }
})
