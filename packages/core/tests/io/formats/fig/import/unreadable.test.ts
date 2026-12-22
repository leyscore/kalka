import { expect, test } from 'bun:test'

import { parseFigFile } from '#core/io/formats/fig/read'

test.each([
  ['a few stray bytes', Uint8Array.from({ length: 10 }, (_, index) => index)],
  ['bytes that are no archive', new Uint8Array(50).fill(0xff)]
])('%s are refused with an error', async (_what, bytes) => {
  await expect(parseFigFile(bytes.buffer)).rejects.toThrow()
})

test('a file given up on before it is read fails as cancelled, not as unreadable', async () => {
  const opening = parseFigFile(new ArrayBuffer(0), { signal: AbortSignal.abort() })

  await expect(opening).rejects.toMatchObject({ name: 'AbortError' })
})
