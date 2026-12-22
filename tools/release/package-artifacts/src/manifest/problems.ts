export interface PackageProblem {
  packageName: string
  /** The manifest field at fault, such as `exports["."].bun`. */
  field: string
  message: string
}

export function describeProblems(problems: readonly PackageProblem[]): string {
  return problems.map((it) => `${it.packageName}: ${it.field} ${it.message}`).join('\n')
}

export function assertSound(problems: readonly PackageProblem[]): void {
  if (problems.length > 0) throw new Error(describeProblems(problems))
}
