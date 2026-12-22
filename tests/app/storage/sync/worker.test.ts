import { afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test'

import { newJob, NOT_BEFORE_REPAIRED, type SyncJob } from '@/app/storage/sync/job'
import { createMemoryQueue } from '@/app/storage/sync/queue'
import { createSyncWorker } from '@/app/storage/sync/worker'

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

function setUp() {
  const queue = createMemoryQueue()
  const done: string[] = []
  const nothingMore = (_job: SyncJob): Promise<void> => Promise.resolve()
  const state = { online: true, during: nothingMore }
  const wake = createSyncWorker({
    queue,
    isOnline: () => state.online,
    async work(job) {
      await state.during(job)
      done.push(job.canvasId)
      await queue.change((jobs) => jobs.filter(({ id }) => id !== job.id))
    }
  })
  const add = (canvasId: string, nextAttemptAt = Date.now()) =>
    queue.change((jobs) => [...jobs, { ...newJob('putCanvas', canvasId, 1), nextAttemptAt }])
  return { queue, done, state, wake, add }
}

/** Lets the timers up to then fire, and what they started finish. */
async function pass(ms: number): Promise<void> {
  jest.advanceTimersByTime(ms)
  for (let turn = 0; turn < 50; turn++) await Promise.resolve()
}

test('jobs are done one at a time, those added on the way included', async () => {
  const { done, state, wake, add } = setUp()
  let running = 0
  state.during = async ({ canvasId }) => {
    expect(++running).toBe(1)
    if (canvasId === 'a') {
      await add('c')
      void wake()
    }
    running--
  }
  await add('a')
  await add('b')
  await Promise.all([wake(), wake()])
  expect(done).toEqual(['a', 'b', 'c'])
})

test('a job is waited for until it is due, and one that is parked is not', async () => {
  const { done, wake, add } = setUp()
  await add('later', Date.now() + 3_000)
  await add('parked', NOT_BEFORE_REPAIRED)
  await wake()
  await pass(2_900)
  expect(done).toEqual([])
  await pass(200)
  expect(done).toEqual(['later'])
  expect(jest.getTimerCount()).toBe(0)
})

test('nothing is tried without a network', async () => {
  const { done, state, wake, add } = setUp()
  await add('a')
  state.online = false
  await wake()
  expect(done).toEqual([])
  state.online = true
  await pass(5_000)
  expect(done).toEqual(['a'])
})

test('a queue that cannot be read is tried again', async () => {
  const quiet = spyOn(console, 'warn').mockImplementation(() => undefined)
  const { queue, done, wake, add } = setUp()
  await add('a')
  const broken = spyOn(queue, 'list').mockRejectedValueOnce(new Error('Locked'))
  await wake()
  expect(done).toEqual([])
  await pass(5_000)
  expect(done).toEqual(['a'])
  broken.mockRestore()
  quiet.mockRestore()
})
