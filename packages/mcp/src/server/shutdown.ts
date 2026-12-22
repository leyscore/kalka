export type Cleanup = () => Promise<void> | void

/** Runs every step in turn, whatever the ones before it threw, then reports what went wrong. */
export async function runCleanups(steps: readonly Cleanup[]): Promise<void> {
  const errors: unknown[] = []
  for (const step of steps) {
    try {
      await step()
    } catch (error) {
      errors.push(error)
    }
  }
  if (errors.length > 1) throw new AggregateError(errors, 'Multiple shutdown errors')
  if (errors.length === 1) throw errors[0]
}
