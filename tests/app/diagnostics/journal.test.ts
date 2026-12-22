import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { addToJournal, diagnostics } from '@/app/diagnostics/journal'
import { useDiagnosticsSettings } from '@/app/diagnostics/settings'
import type { DiagnosticEvent } from '@/app/diagnostics/types'

const { diagnosticsRetention } = useDiagnosticsSettings()

beforeEach(() => diagnostics.clear())
afterEach(() => {
  diagnosticsRetention.value = 500
})

function event(timestamp: number): DiagnosticEvent {
  return {
    id: `event-${timestamp}`,
    timestamp,
    category: 'ai',
    level: 'info',
    name: 'chat.stopped',
    attributes: {}
  }
}
const times = async () => (await diagnostics.list()).map(({ timestamp }) => timestamp)

describe('the diagnostics journal', () => {
  test('lists events as they were added, the latest first', async () => {
    addToJournal(event(1))
    addToJournal(event(2))
    expect(await diagnostics.list()).toEqual([event(2), event(1)])
  })

  test('lets the oldest go past the number to keep', async () => {
    diagnosticsRetention.value = 50
    for (let time = 1; time <= 53; time++) addToJournal(event(time))
    expect(await times()).toEqual(Array.from({ length: 50 }, (_, i) => 53 - i))
    await diagnostics.prune(2)
    expect(await times()).toEqual([53, 52])
  })

  test('exports what is kept after what it ran on', async () => {
    addToJournal(event(1))
    expect(JSON.parse(await diagnostics.export({ app: '1.0' }))).toEqual({
      environment: { app: '1.0' },
      events: [event(1)]
    })
  })

  test('tells of every change until asked to stop', async () => {
    let told = 0
    const stop = diagnostics.subscribe(() => told++)
    addToJournal(event(1))
    expect(told).toBe(1)
    await diagnostics.prune(1)
    await diagnostics.clear()
    expect(told).toBe(3)
    stop()
    addToJournal(event(2))
    expect(told).toBe(3)
  })
})

test('without a disk to write to, the events of this run are still listed', async () => {
  const warned = spyOn(console, 'warn').mockImplementation(() => undefined)
  const put = spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('Disk full', 'QuotaExceededError')
  })
  try {
    addToJournal(event(1))
    addToJournal(event(2))
    expect(await times()).toEqual([2, 1])
    expect(warned).toHaveBeenCalledTimes(1)
    await diagnostics.prune(1)
    expect(await times()).toEqual([2])
    await diagnostics.clear()
    expect(await times()).toEqual([])
  } finally {
    put.mockRestore()
    warned.mockRestore()
  }
})
