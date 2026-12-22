import type { RecoverySnapshot, SnapshotShelf } from '@/app/document/recovery/types'

const copyOf = (snapshot: RecoverySnapshot): RecoverySnapshot => ({
  ...snapshot,
  figBytes: new Uint8Array(snapshot.figBytes)
})

/** Snapshots that last as long as the page, for a browser that keeps no database. */
export function createMemoryShelf(): SnapshotShelf {
  const held = new Map<string, RecoverySnapshot>()
  return {
    rows: async () => [...held.values()].map(({ figBytes: _bytes, ...row }) => row),
    async find(id) {
      const snapshot = held.get(id)
      return snapshot ? copyOf(snapshot) : null
    },
    put: async (snapshot) => void held.set(snapshot.id, copyOf(snapshot)),
    async drop(id) {
      if (id === undefined) held.clear()
      else held.delete(id)
    }
  }
}
