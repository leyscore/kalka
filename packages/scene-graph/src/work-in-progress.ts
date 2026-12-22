/** What a graph can be in the middle of, which changes how it takes a write. */
export type GraphWork = 'preview' | 'keeping-source' | 'import' | 'layout' | 'derived-layout'

/** The work a graph is in the middle of, the outermost first; the same one can be in itself. */
export class WorkInProgress {
  private readonly nested: GraphWork[] = []

  includes(work: GraphWork): boolean {
    return this.nested.includes(work)
  }

  /** Runs `fn` as a part of `work`, which ends with it, also when it throws. */
  during<T>(work: GraphWork, fn: () => T): T {
    this.nested.push(work)
    try {
      return fn()
    } finally {
      this.nested.pop()
    }
  }
}
