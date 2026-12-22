import type { DBSchema } from 'idb'

import { APP_DATABASE_NAMES, connectAppDatabase, defineAppDatabase } from '@/app/storage/idb'

import type { DiagnosticCategory, DiagnosticEvent } from './types'

interface EventsDatabase extends DBSchema {
  events: {
    key: string
    value: DiagnosticEvent
    indexes: { 'by-timestamp': number; 'by-category': DiagnosticCategory }
  }
}

const eventsDatabase = defineAppDatabase<EventsDatabase>({
  name: APP_DATABASE_NAMES.diagnostics,
  version: 1,
  callbacks: {
    upgrade(database) {
      if (database.objectStoreNames.contains('events')) return
      const table = database.createObjectStore('events', { keyPath: 'id' })
      table.createIndex('by-timestamp', 'timestamp')
      table.createIndex('by-category', 'category')
    }
  }
})

/** The events this device keeps from one run of the app to the next, oldest first. */
export function openEventsOnDisk() {
  const connection = connectAppDatabase(eventsDatabase)
  return {
    all: async () => (await connection.open()).getAllFromIndex('events', 'by-timestamp'),
    clear: async () => (await connection.open()).clear('events'),
    /** Adds an event, if any, and lets the oldest go until `kept` are left. */
    async keep(kept: number, event?: DiagnosticEvent): Promise<void> {
      const change = (await connection.open()).transaction('events', 'readwrite')
      if (event) await change.store.put(event)
      let surplus = (await change.store.count()) - kept
      let oldest = surplus > 0 ? await change.store.index('by-timestamp').openCursor() : null
      while (oldest && surplus > 0) {
        await oldest.delete()
        surplus--
        oldest = await oldest.continue()
      }
      await change.done
    }
  }
}
