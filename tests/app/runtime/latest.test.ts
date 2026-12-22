import { describe, expect, test } from 'bun:test'

import { createDeferred } from '@/app/runtime/deferred'
import { createLatestRunner } from '@/app/runtime/latest'

describe('running a job for its latest state', () => {
  test('runs once more, not once per request, for what is asked while it runs', async () => {
    const first = createDeferred<undefined>()
    let state = 1
    const seen: number[] = []
    const { run } = createLatestRunner(
      async () => {
        seen.push(state)
        if (seen.length === 1) await first.promise
      },
      () => undefined
    )
    const asked = [run()]
    while (state < 50) {
      state++
      asked.push(run())
    }
    first.resolve(undefined)
    await Promise.all(asked)
    expect(seen).toEqual([1, 50])
  })

  test('tries again after a failure only when it was asked meanwhile', async () => {
    const first = createDeferred<undefined>()
    const late: unknown[] = []
    let runs = 0
    const { run } = createLatestRunner(
      async () => {
        runs++
        if (runs === 1) await first.promise
        throw new Error(`run ${runs}`)
      },
      (error) => late.push(error)
    )
    const waiting = run()
    void run().catch(() => undefined)
    first.resolve(undefined)
    await expect(waiting).rejects.toThrow('run 1')
    await Bun.sleep(0)
    expect(runs).toBe(2)
    expect(String(late)).toContain('run 2')
  })

  test('does nothing once stopped', async () => {
    let runs = 0
    const { run, stop } = createLatestRunner(
      async () => {
        runs++
      },
      () => undefined
    )
    stop()
    await run()
    expect(runs).toBe(0)
  })
})
