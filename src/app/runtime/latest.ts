export interface LatestRunner {
  /** Asks for a run that sees everything up to now; settles once such a run ended. */
  run: () => Promise<void>
  /** Runs no more; a run under way ends on its own. */
  stop: () => void
}

/**
 * Runs `job` one at a time for work that only matters in its latest state, such as saving a
 * document: however often it is asked for while it runs, it runs once more after. A run that
 * fails rejects for everyone who waited, and what was asked meanwhile is tried again, whose own
 * failure goes to `onLateFailure`, as nobody waits for that one.
 */
export function createLatestRunner(
  job: () => Promise<void>,
  onLateFailure: (error: unknown) => void
): LatestRunner {
  let stopped = false
  let asked = false
  let active: Promise<void> | null = null

  async function runWhileAsked(): Promise<void> {
    while (asked) {
      asked = false
      await job()
    }
  }

  function run(): Promise<void> {
    if (stopped) return Promise.resolve()
    asked = true
    active ??= runWhileAsked().finally(() => {
      active = null
      if (asked) run().catch(onLateFailure)
    })
    return active
  }

  return {
    run,
    stop: () => {
      stopped = true
      asked = false
    }
  }
}
