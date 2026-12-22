import { describe, expect, test } from 'bun:test'
import path from 'node:path'

import { gateErrors, JOBS, type Job } from '#ci/jobs'
import { SCOPES, type Scope } from '#ci/scope'
import * as v from 'valibot'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

/** The jobs of a run that went as it should. */
function passing(scope: Scope): Record<string, Job> {
  const jobs = Object.entries(JOBS).map(([name, scopes]): [string, Job] => [
    name,
    { result: scopes.includes(scope) ? 'success' : 'skipped' }
  ])
  jobs.push(['changes', { result: 'success', outputs: { scope } }])
  return Object.fromEntries(jobs)
}

describe.each([...SCOPES])('a change of scope %s', (scope) => {
  test('passes with the jobs it needs', () => {
    expect(gateErrors(passing(scope))).toEqual([])
  })

  test.each(Object.keys(JOBS))('needs %s to end as expected', (job) => {
    const isNeeded = JOBS[job]?.includes(scope)
    const others: Array<Job['result']> = isNeeded
      ? ['cancelled', 'failure', 'skipped']
      : ['cancelled', 'failure', 'success']
    const error = isNeeded
      ? `${job} did not succeed`
      : `${job} was not skipped for ${scope} routing`
    for (const result of others)
      expect(gateErrors({ ...passing(scope), [job]: { result } })).toEqual([error])
    expect(gateErrors({ ...passing(scope), [job]: undefined })).toEqual([error])
  })
})

test('a change without a known scope never passes', () => {
  const jobs = passing('docs')
  const failed = 'Change detection did not succeed'
  expect(gateErrors({})).toEqual([failed])
  for (const result of ['cancelled', 'failure', 'skipped'] as const)
    expect(gateErrors({ ...jobs, changes: { result, outputs: { scope: 'docs' } } })).toEqual([
      failed
    ])
  const unknown: Array<Job['outputs']> = [undefined, {}, { scope: '' }, { scope: 'toString' }]
  for (const outputs of unknown)
    expect(gateErrors({ ...jobs, changes: { result: 'success', outputs } })).toEqual([
      'Invalid or missing change scope'
    ])
})

const workflow = v.object({
  jobs: v.record(v.string(), v.object({ needs: v.optional(v.unknown()) }))
})

test('the gate waits for every job of the workflow, and knows them all', async () => {
  const root = await resolveWorkspaceRoot(import.meta.dir)
  const file = Bun.file(path.join(root, '.github/workflows/ci.yml'))
  const { jobs } = v.parse(workflow, Bun.YAML.parse(await file.text()))
  const { result: gate, ...checks } = jobs
  const known = ['changes', ...Object.keys(JOBS)].sort()
  expect(Object.keys(checks).sort()).toEqual(known)
  expect(v.parse(v.array(v.string()), gate?.needs).sort()).toEqual(known)
})
