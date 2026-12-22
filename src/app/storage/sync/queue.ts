import type { DBSchema } from 'idb'

import { APP_DATABASE_NAMES, connectAppDatabase, defineAppDatabase } from '@/app/storage/idb'

import type { SyncJob } from './job'

/** What is left to do in the workspace, kept across launches. */
export interface SyncQueue {
  /** The oldest first. */
  list(): Promise<SyncJob[]>
  /** Replaces the jobs by what `change` makes of them, in one step whoever else is writing. */
  change(change: (jobs: SyncJob[]) => SyncJob[]): Promise<void>
}

const byAge = (jobs: SyncJob[]) => jobs.sort((a, b) => a.createdAt - b.createdAt)

interface QueueDatabase extends DBSchema {
  jobs: { key: string; value: SyncJob }
}

const queueDatabase = defineAppDatabase<QueueDatabase>({
  name: APP_DATABASE_NAMES.outbox,
  version: 1,
  callbacks: {
    upgrade(database) {
      if (database.objectStoreNames.contains('jobs')) return
      database.createObjectStore('jobs', { keyPath: 'id' })
    }
  }
})

export function createDatabaseQueue(): SyncQueue {
  const database = connectAppDatabase(queueDatabase)
  return {
    list: async () => byAge(await (await database.open()).getAll('jobs')),
    async change(change) {
      const transaction = (await database.open()).transaction('jobs', 'readwrite')
      const { store } = transaction
      const before = byAge(await store.getAll())
      const after = change([...before])
      await Promise.all([
        ...before
          .filter((job) => !after.some(({ id }) => id === job.id))
          .map(({ id }) => store.delete(id)),
        ...after.filter((job) => !before.includes(job)).map((job) => store.put(job)),
        transaction.done
      ])
    }
  }
}

export function createMemoryQueue(): SyncQueue {
  let jobs: SyncJob[] = []
  return {
    list: async () => byAge([...jobs]),
    async change(change) {
      jobs = change([...jobs])
    }
  }
}
