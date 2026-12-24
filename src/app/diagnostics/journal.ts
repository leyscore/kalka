import { createTaskQueue } from '@/app/runtime/mutex'

import { openEventsOnDisk } from './disk'
import { getDiagnosticsRetention, type DiagnosticsRetention } from './settings'
import type { DiagnosticEvent } from './types'

type EventsOnDisk = ReturnType<typeof openEventsOnDisk>

/** The most this page remembers by itself, for when nothing can be stored. */
const MOST_REMEMBERED = 1000

/** The events since the page opened, oldest first: what is shown when the disk fails. */
let remembered: DiagnosticEvent[] = []
let disk: EventsOnDisk | null = null
/** Set for good once the disk failed: what it then lacks is only remembered. */
let diskFailed = false

const inOrder = createTaskQueue()
const listeners = new Set<() => void>()

function tellListeners(): void {
  for (const listener of listeners) listener()
}

/** Works on what is stored, after every change already asked for; null when nothing can be. */
function onDisk<T>(work: (events: EventsOnDisk) => Promise<T>): Promise<T | null> {
  return inOrder(async () => {
    if (diskFailed || typeof indexedDB === 'undefined') return null
    try {
      disk ??= openEventsOnDisk()
      return await work(disk)
    } catch (error) {
      console.warn('[Diagnostics] Events are only remembered until the page closes:', error)
      diskFailed = true
      return null
    }
  })
}

function rememberOnly(kept: DiagnosticsRetention): void {
  remembered = remembered.slice(-Math.min(kept, MOST_REMEMBERED))
}

export function addToJournal(event: DiagnosticEvent): void {
  remembered.push(event)
  rememberOnly(getDiagnosticsRetention())
  void onDisk((events) => events.keep(getDiagnosticsRetention(), event))
  tellListeners()
}

/** What happened lately, on this device only, until the person sends it to someone. */
export const diagnostics = {
  /** Every event kept, the latest first. */
  async list(): Promise<DiagnosticEvent[]> {
    const stored = await onDisk((events) => events.all())
    return (stored ?? remembered).toReversed()
  },
  /** The events as a report to send, with the `environment` needed to reproduce them. */
  async export(environment: Record<string, unknown> = {}): Promise<string> {
    return JSON.stringify({ environment, events: await diagnostics.list() }, null, 2)
  },
  /** Keeps the latest events only. */
  async prune(kept: DiagnosticsRetention): Promise<void> {
    rememberOnly(kept)
    await onDisk((events) => events.keep(kept))
    tellListeners()
  },
  async clear(): Promise<void> {
    remembered = []
    await onDisk((events) => events.clear())
    tellListeners()
  },
  /** Calls `listener` whenever the events change, until the function it returns is called. */
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
}
