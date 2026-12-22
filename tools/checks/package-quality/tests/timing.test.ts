import { expect, test } from 'bun:test'

import { timed } from '#package-quality/timing'

const result = { sound: true }
const failure = new Error('broken import')
const fail = async () => {
  throw failure
}

test('a phase says how long it took and how it ended', async () => {
  const lines: string[] = []
  expect(
    await timed(
      'imports',
      async () => result,
      (line) => lines.push(line)
    )
  ).toBe(result)
  await expect(timed('types', fail, (line) => lines.push(line))).rejects.toBe(failure)
  expect(lines[0]).toMatch(/^\[package-quality\] imports: completed in \d+\.\d\ds$/)
  expect(lines[1]).toMatch(/^\[package-quality\] types: failed in \d+\.\d\ds$/)
})

test('a line that cannot be printed changes nothing', async () => {
  const jam = () => {
    throw new Error('closed output')
  }
  expect(await timed('imports', async () => result, jam)).toBe(result)
  await expect(timed('types', fail, jam)).rejects.toBe(failure)
})
