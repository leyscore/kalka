import { expect, test } from 'bun:test'

import { oneAtATime } from '../src/content/one-at-a-time'

test('leaves out a copy asked for while another runs, then takes the next one', async () => {
  const alone = oneAtATime()
  const ran: string[] = []
  const first = Promise.withResolvers<null>()

  const running = alone(async () => {
    ran.push('first')
    await first.promise
  })
  await alone(async () => void ran.push('second'))
  expect(ran).toEqual(['first'])

  first.resolve(null)
  await running
  await alone(async () => void ran.push('third'))
  expect(ran).toEqual(['first', 'third'])
})

test('takes the next copy after one that failed', async () => {
  const alone = oneAtATime()
  const failed = alone(async () => {
    throw new Error('The page went away.')
  })
  const reason: unknown = await failed.catch((error: unknown) => error)
  expect(String(reason)).toContain('The page went away.')

  let ran = false
  await alone(async () => void (ran = true))
  expect(ran).toBe(true)
})
