import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { ref } from 'vue'

import { createEditor } from '@kalka/core/editor'

import { createDocumentChanges } from '@/app/document/io/changes'
import {
  createDocumentRecovery,
  snapshotWait,
  type DocumentRecoveryOptions
} from '@/app/document/recovery/controller'
import { createMemoryShelf } from '@/app/document/recovery/shelves/memory'
import { createRecoveryStore } from '@/app/document/recovery/store'
import type { SnapshotShelf } from '@/app/document/recovery/types'
import { createDeferred } from '@/app/runtime/deferred'

const disposals: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
})

/** A step a test holds: what runs through it waits, once closed, until it opens. */
function gate() {
  let held = createDeferred<undefined>()
  held.resolve(undefined)
  return {
    pass: () => held.promise,
    close: () => {
      held = createDeferred<undefined>()
    },
    open: () => held.resolve(undefined)
  }
}

/** A document whose snapshots hold the revision they were built at. */
function documentWith(overrides: Partial<DocumentRecoveryOptions> = {}) {
  const revision = ref(0)
  const enabled = ref(true)
  const kept = { elsewhere: false }
  const building = gate()
  const writing = gate()
  const removing = gate()
  const builds: number[] = []
  const memory = createMemoryShelf()
  const shelf: SnapshotShelf = {
    ...memory,
    put: async (snapshot) => {
      await writing.pass()
      return memory.put(snapshot)
    },
    drop: async (id) => {
      await removing.pass()
      return memory.drop(id)
    }
  }
  const recovery = createDocumentRecovery({
    documentName: () => 'Poster',
    revision: () => revision.value,
    async build() {
      const at = revision.value
      builds.push(at)
      await building.pass()
      return new Uint8Array([at])
    },
    isKeptElsewhere: () => kept.elsewhere,
    isEnabled: () => enabled.value,
    store: createRecoveryStore(shelf),
    recoveryId: 'poster',
    ...overrides
  })
  disposals.push(recovery.dispose)
  return {
    revision,
    enabled,
    kept,
    building,
    writing,
    removing,
    builds,
    recovery,
    /** The revision each snapshot holds, by ID. */
    async snapshots() {
      const rows = await memory.rows()
      const found = await Promise.all(rows.map(({ id }) => memory.find(id)))
      return Object.fromEntries(found.map((each) => [each?.id, each?.figBytes[0]]))
    }
  }
}

describe('keeping a document for recovery', () => {
  test('keeps edits nothing else holds, and builds nothing without them', async () => {
    const { revision, kept, builds, recovery, snapshots } = documentWith()
    await recovery.keepNow()
    revision.value = 1
    kept.elsewhere = true
    await recovery.keepNow()
    expect(builds).toEqual([])
    kept.elsewhere = false
    await recovery.keepNow()
    await recovery.keepNow()
    expect(builds).toEqual([1])
    expect(await snapshots()).toEqual({ poster: 1 })
  })

  test('builds twice, not a hundred times, for edits made during a build', async () => {
    const { revision, building, builds, recovery, snapshots } = documentWith()
    building.close()
    revision.value = 1
    const asked = [recovery.keepNow()]
    await Bun.sleep(0)
    while (revision.value < 100) {
      revision.value++
      asked.push(recovery.keepNow())
    }
    building.open()
    await Promise.all(asked)
    expect(builds).toEqual([1, 100])
    expect(await snapshots()).toEqual({ poster: 100 })
  })

  test('tells a close or a reload that the snapshot failed, and can be asked again', async () => {
    const memory = createMemoryShelf()
    let isFull = true
    const store = createRecoveryStore({
      ...memory,
      put: (snapshot) =>
        isFull ? Promise.reject(new Error('The quota is spent')) : memory.put(snapshot)
    })
    const { revision, recovery } = documentWith({ store })
    revision.value = 1
    await expect(recovery.keepNow()).rejects.toThrow('The quota is spent')
    isFull = false
    await recovery.keepNow()
    expect(await memory.rows()).toHaveLength(1)
  })

  test('follows edits of the content, not what is drawn', async () => {
    const editor = createEditor()
    const changes = createDocumentChanges(editor)
    disposals.push(changes.dispose, editor.dispose)
    const { builds, recovery } = documentWith({ revision: changes.revision })
    editor.requestRender()
    await recovery.keepNow()
    expect(builds).toHaveLength(0)
    editor.createShape('RECTANGLE', 0, 0, 100, 100)
    await recovery.keepNow()
    expect(builds).toHaveLength(1)
  })
})

describe('a document that is saved or given up', () => {
  test('leaves no snapshot once it is saved', async () => {
    const { revision, recovery, snapshots } = documentWith()
    revision.value = 1
    await recovery.keepNow()
    await recovery.release(1)
    expect(await snapshots()).toEqual({})
    await recovery.keepNow()
    expect(await snapshots()).toEqual({})
  })

  test('keeps a snapshot of edits made after what was saved', async () => {
    const { revision, recovery, snapshots } = documentWith()
    revision.value = 2
    await recovery.keepNow()
    await recovery.release(1)
    expect(await snapshots()).toEqual({ poster: 2 })
  })

  test.each(['release', 'discard'] as const)(
    '%s drops the snapshot being built or written as it is asked',
    async (end) => {
      for (const step of ['building', 'writing'] as const) {
        const { revision, recovery, snapshots, ...steps } = documentWith()
        steps[step].close()
        revision.value = 1
        const keeping = recovery.keepNow()
        await Bun.sleep(0)
        const ending = end === 'release' ? recovery.release(1) : recovery.discard()
        steps[step].open()
        await Promise.all([keeping, ending])
        expect(await snapshots()).toEqual({})
      }
    }
  )

  test('writes nothing more once it is closed', async () => {
    const { revision, building, recovery, snapshots } = documentWith()
    building.close()
    revision.value = 1
    const keeping = recovery.keepNow()
    await Bun.sleep(0)
    recovery.dispose()
    building.open()
    await keeping
    await recovery.keepNow()
    expect(await snapshots()).toEqual({})
  })
})

describe('a restored snapshot', () => {
  test('goes on under its own ID, as saved work until the next edit', async () => {
    const { revision, writing, builds, recovery, snapshots } = documentWith()
    writing.close()
    revision.value = 1
    const keeping = recovery.keepNow()
    await Bun.sleep(0)
    const adopting = recovery.adopt('restored')
    writing.open()
    await Promise.all([keeping, adopting])
    expect(recovery.id()).toBe('restored')
    expect(await snapshots()).toEqual({})

    await recovery.keepNow()
    expect(builds).toEqual([1])
    revision.value = 2
    await recovery.keepNow()
    expect(await snapshots()).toEqual({ restored: 2 })
  })
})

describe('recovery turned off in the settings', () => {
  test('drops the snapshot, and keeps edits made once it is on again', async () => {
    const { revision, enabled, builds, recovery, snapshots } = documentWith()
    revision.value = 1
    await recovery.keepNow()
    enabled.value = false
    revision.value = 2
    await recovery.keepNow()
    expect(await snapshots()).toEqual({})

    enabled.value = true
    await recovery.keepNow()
    expect(builds).toEqual([1])
    revision.value = 3
    await recovery.keepNow()
    expect(await snapshots()).toEqual({ poster: 3 })
  })

  test('does not drop a snapshot kept after it was turned on again', async () => {
    const { revision, enabled, removing, recovery, snapshots } = documentWith()
    revision.value = 1
    await recovery.keepNow()
    removing.close()
    enabled.value = false
    enabled.value = true
    revision.value = 2
    const keeping = recovery.keepNow()
    await Bun.sleep(0)
    expect(await snapshots()).toEqual({ poster: 1 })
    removing.open()
    await keeping
    expect(await snapshots()).toEqual({ poster: 2 })
  })
})

describe('when a snapshot is kept', () => {
  test('waits for a pause in the edits, and ten seconds at most', () => {
    expect(snapshotWait(50_000, 50_000, null)).toBe(1000)
    expect(snapshotWait(55_000, 50_000, null)).toBe(1000)
    expect(snapshotWait(59_800, 50_000, null)).toBe(200)
    expect(snapshotWait(70_000, 50_000, null)).toBe(0)
  })

  test('gives a document that is slow to build twenty times that long between two', () => {
    const quick = { builtAt: 50_000, tookMs: 40 }
    expect(snapshotWait(51_000, 51_000, quick)).toBe(1000)
    const slow = { builtAt: 50_000, tookMs: 3000 }
    expect(snapshotWait(60_000, 60_000, slow)).toBe(50_000)
    expect(snapshotWait(120_000, 120_000, slow)).toBe(1000)
  })

  test('comes by itself after an edit', async () => {
    const warned = spyOn(console, 'warn')
    const { revision, recovery, snapshots } = documentWith()
    revision.value = 1
    await Bun.sleep(1200)
    expect(await snapshots()).toEqual({ poster: 1 })
    expect(recovery.id()).toBe('poster')
    // Documents of other tests may still be open, and have warnings of their own.
    expect(warned).not.toHaveBeenCalledWith('[Recovery] Snapshot failed:', expect.anything())
    warned.mockRestore()
  })
})
