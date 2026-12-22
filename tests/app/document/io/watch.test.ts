import { afterEach, expect, setSystemTime, test } from 'bun:test'

import { fileAtPath } from '@/app/document/io/place'
import { createPlaceWatcher } from '@/app/document/io/watch'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  setSystemTime()
  await clearTauriMocks()
})

interface Watch {
  paths: string[]
  options: { delayMs: number }
  onEvent: { onmessage: (event: unknown) => void }
}

/** The desktop's file watches, in the order they were asked for. */
async function desktopWatches() {
  const watches: Watch[] = []
  await mockTauriIPC((command, args) => {
    if (command === 'plugin:fs|watch') watches.push(args as Watch)
    return watches.length
  })
  return watches
}

/** Lets the plugin load and the watch start. */
async function started(watches: Watch[], count: number): Promise<void> {
  for (let tries = 0; tries < 100 && watches.length < count; tries++) await Bun.sleep(1)
  expect(watches).toHaveLength(count)
}

const MODIFIED = { type: { modify: { kind: 'data' } } }

test('tells of a change another app makes, not of being read or of our own save', async () => {
  const watches = await desktopWatches()
  let changes = 0
  const watcher = createPlaceWatcher(() => changes++)
  watcher.follow(fileAtPath('/work/poster.fig'))
  await started(watches, 1)
  const [{ paths, options, onEvent }] = watches
  expect({ paths, options }).toMatchObject({
    paths: ['/work/poster.fig'],
    options: { delayMs: 500 }
  })

  onEvent.onmessage({ type: { access: { kind: 'open' } } })
  onEvent.onmessage({ type: 'any' })
  expect(changes).toBe(0)
  onEvent.onmessage(MODIFIED)
  expect(changes).toBe(1)

  const saved = new Date('2026-12-22T10:00:00Z').getTime()
  setSystemTime(saved)
  watcher.noteOwnWrite()
  setSystemTime(saved + 999)
  onEvent.onmessage(MODIFIED)
  expect(changes).toBe(1)
  setSystemTime(saved + 1000)
  onEvent.onmessage(MODIFIED)
  expect(changes).toBe(2)
})

test('follows one file at a time, and none once stopped', async () => {
  const watches = await desktopWatches()
  let changes = 0
  const watcher = createPlaceWatcher(() => changes++)
  watcher.follow(fileAtPath('/work/first.fig'))
  watcher.follow(fileAtPath('/work/second.fig'))
  await started(watches, 2)
  const [first, second] = ['first', 'second'].map((name) =>
    watches.find(({ paths }) => paths[0].includes(name))
  )
  first?.onEvent.onmessage(MODIFIED)
  expect(changes).toBe(0)
  second?.onEvent.onmessage(MODIFIED)
  expect(changes).toBe(1)
  watcher.stop()
  second?.onEvent.onmessage(MODIFIED)
  expect(changes).toBe(1)

  // A Kalka folder is many files: it is not followed.
  watcher.follow({ kind: 'folder', path: '/work/site' })
  await Bun.sleep(5)
  expect(watches).toHaveLength(2)
})
