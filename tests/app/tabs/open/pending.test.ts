import { expect, test } from 'bun:test'

import { decideInTurn } from '@/app/tabs/open/pending'

test('decides whether a file is open one request at a time, in order', async () => {
  const log: string[] = []
  const slow = decideInTurn(async () => {
    log.push('first starts')
    await Bun.sleep(5)
    log.push('first ends')
    return 1
  })
  const quick = decideInTurn(async () => {
    log.push('second')
    return 2
  })
  expect(await Promise.all([slow, quick])).toEqual([1, 2])
  expect(log).toEqual(['first starts', 'first ends', 'second'])
})

test('a decision that fails leaves the next one working', async () => {
  const failing = decideInTurn(() => Promise.reject(new Error('unreadable')))
  const next = decideInTurn(() => Promise.resolve('opened'))
  await expect(failing).rejects.toThrow('unreadable')
  expect(await next).toBe('opened')
})
