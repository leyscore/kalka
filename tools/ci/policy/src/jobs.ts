import { SCOPES, type Scope } from './scope.ts'

/** The job that finds the scope of a change. */
const DETECTION = 'changes'

/** The scopes in which each job of the workflow has to pass; it must be skipped in the others. */
export const JOBS: Record<string, readonly Scope[]> = {
  'commit-messages': SCOPES,
  documentation: ['docs'],
  'source-quality': ['code'],
  'package-quality': ['code'],
  'repository-quality': ['code'],
  storybook: ['code'],
  desktop: ['code'],
  'unit-tests': ['code'],
  'fig-regression': ['code'],
  'rust-engine': ['code'],
  'openpencil-heritage': ['code']
}

/** A job as GitHub's `needs` context describes it. */
export interface Job {
  result: 'cancelled' | 'failure' | 'skipped' | 'success'
  outputs?: Record<string, string>
}

/**
 * Why a change cannot merge. This is the only required check of the repository, so anything but
 * the expected results is an error: a job that did not run, and also one that ran for nothing,
 * which means that the scope it was given is not the one it saw.
 */
export function gateErrors(jobs: Partial<Record<string, Job>>): string[] {
  const detection = jobs[DETECTION]
  if (detection?.result !== 'success') return ['Change detection did not succeed']
  const scope = SCOPES.find((it) => it === detection.outputs?.scope)
  if (!scope) return ['Invalid or missing change scope']

  return Object.entries(JOBS).flatMap(([job, scopes]) => {
    const result = jobs[job]?.result
    if (scopes.includes(scope)) return result === 'success' ? [] : [`${job} did not succeed`]
    return result === 'skipped' ? [] : [`${job} was not skipped for ${scope} routing`]
  })
}
