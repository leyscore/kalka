import 'fake-indexeddb/auto'
import { describe, expect, test } from 'bun:test'

import { newJob, queued } from '@/app/storage/sync/job'
import { createDatabaseQueue, createMemoryQueue } from '@/app/storage/sync/queue'

describe.each([
  ['a database', createDatabaseQueue],
  ['memory', createMemoryQueue]
])('a queue in %s', (_where, createQueue) => {
  test('keeps its jobs by age, and loses none to someone writing at the same time', async () => {
    const queue = createQueue()
    const jobs = [3, 1, 2].map((age) => newJob('putCanvas', `document-${age}`, 1, age))
    await Promise.all(jobs.map((job) => queue.change((all) => queued(all, job))))
    expect((await queue.list()).map(({ createdAt }) => createdAt)).toEqual([1, 2, 3])

    await queue.change((all) =>
      all.flatMap((job) => {
        if (job.createdAt === 1) return []
        return job.createdAt === 2 ? { ...job, attempts: 4 } : job
      })
    )
    expect((await queue.list()).map(({ attempts }) => attempts)).toEqual([4, 0])
  })
})
