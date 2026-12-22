import { createNanoEvents, type Emitter } from 'nanoevents'

import type { SceneGraphEvents } from './types'

/** Listeners that failed on events held back until a change was made. The change stands. */
export class CommittedGraphEventError extends AggregateError {
  readonly committed = true
  override readonly name = 'CommittedGraphEventError'

  constructor(failures: readonly unknown[]) {
    super(failures, 'Committed graph event delivery failed')
  }
}

/** Calls each of `deliveries`, whatever the ones before did, then reports those that failed. */
function deliverAll(deliveries: ReadonlyArray<() => void>): void {
  const failures = deliveries.flatMap((deliver) => {
    try {
      deliver()
      return []
    } catch (failure) {
      return [failure]
    }
  })
  if (failures.length > 0) throw new CommittedGraphEventError(failures)
}

/** The graph's events, which `batch` can hold back until a whole change is made. */
export class BufferedSceneEmitter implements Emitter<SceneGraphEvents> {
  private readonly listeners = createNanoEvents<SceneGraphEvents>()
  /** The events held back, in order; null outside a batch. */
  private held: Array<() => void> | null = null

  get events() {
    return this.listeners.events
  }

  set events(events) {
    this.listeners.events = events
  }

  on: Emitter<SceneGraphEvents>['on'] = (event, listener) => this.listeners.on(event, listener)

  emit<K extends keyof SceneGraphEvents>(event: K, ...args: Parameters<SceneGraphEvents[K]>): void {
    const deliver = () => this.listeners.emit(event, ...args)
    if (this.held) this.held.push(deliver)
    else deliver()
  }

  /**
   * Runs `change`, and sends its events once it is done. If it throws, its events are dropped;
   * undoing what it did is up to the caller. A batch in another sends its events with it.
   */
  batch<T>(change: () => T): T {
    const outer = this.held
    const held = outer ?? []
    const before = held.length
    this.held = held
    let result: T
    try {
      result = change()
    } catch (error) {
      held.length = before
      throw error
    } finally {
      this.held = outer
    }
    if (!outer) deliverAll(held)
    return result
  }
}
