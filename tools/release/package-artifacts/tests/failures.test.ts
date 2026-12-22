import { expect, test } from 'bun:test'

import { settleAll } from '#package-artifacts/failures'

test('results keep the order of their items', async () => {
  const delays = [20, 0, 10]
  expect(await settleAll(delays, async (delay) => Bun.sleep(delay).then(() => delay))).toEqual(
    delays
  )
})

test('failures wait for every task and are reported together, in order', async () => {
  let running = 0
  let peak = 0
  const finished: number[] = []
  const work = settleAll(
    [1, 2, 3, 4, 5],
    async (item) => {
      peak = Math.max(peak, ++running)
      await Bun.sleep(item === 1 ? 20 : 1)
      running--
      finished.push(item)
      if (item === 1) throw new Error('first')
      if (item === 2) throw 'second'
    },
    { limit: 2, separator: ' and ' }
  )
  await expect(work).rejects.toThrow('first and second')
  expect(finished.toSorted()).toEqual([1, 2, 3, 4, 5])
  expect(peak).toBe(2)
})
