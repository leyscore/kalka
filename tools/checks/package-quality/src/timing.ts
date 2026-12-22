/** Runs a phase of a check and prints how long it took, whether it passed or not. */
export async function timed<Result>(
  phase: string,
  work: () => Promise<Result>,
  print: (line: string) => void = console.log
): Promise<Result> {
  const start = performance.now()
  const stop = (outcome: string) => {
    const seconds = ((performance.now() - start) / 1000).toFixed(2)
    try {
      print(`[package-quality] ${phase}: ${outcome} in ${seconds}s`)
      // oxlint-disable-next-line kalka/no-silent-catch -- A lost line must not fail the check.
    } catch {}
  }
  return work().then(
    (result) => {
      stop('completed')
      return result
    },
    (error: unknown) => {
      stop('failed')
      throw error
    }
  )
}
