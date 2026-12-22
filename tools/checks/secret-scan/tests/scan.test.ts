import { expect, test } from 'bun:test'

import { SCANNERS, scanForSecrets } from '../src/scan.ts'

/** Scans on a machine that has these programs, with the exit code each one ends with. */
function scanWith(installed: Record<string, number>) {
  const tried: string[] = []
  const exitCode = scanForSecrets(([program = '']) => {
    tried.push(program)
    return installed[program]
  })
  return { tried, exitCode }
}

test('the installed scanner has the last word', () => {
  expect(scanWith({ gitleaks: 0, go: 1 })).toEqual({ tried: ['gitleaks'], exitCode: 0 })
  expect(scanWith({ gitleaks: 3, go: 0 })).toEqual({ tried: ['gitleaks'], exitCode: 3 })
})

test('go runs a pinned scanner when there is none', () => {
  expect(scanWith({ go: 0 })).toEqual({ tried: ['gitleaks', 'go'], exitCode: 0 })
  expect(SCANNERS[1]?.[2]).toMatch(/@v\d+\.\d+\.\d+$/)
})

test('a repository that nothing scanned does not pass', () => {
  expect(scanWith({}).exitCode).toBe(1)
})

test('secrets are never printed', () => {
  for (const scanner of SCANNERS) expect(scanner).toContain('--redact')
})
