import { describe, expect, test } from 'bun:test'

import { significantLines } from '../src/lines'
import {
  groupOf,
  indexUpstream,
  lineKind,
  measureHeritage,
  regressions,
  type HeritageReport
} from '../src/measure'
import { formatReport } from '../src/report'

const upstream = indexUpstream(
  [
    {
      path: 'packages/core/src/a.ts',
      source: 'export const answer = 42\n}\nconst inherited = true'
    },
    { path: 'README.md', source: 'export const fromDocs = 1' }
  ],
  'abc'
)

describe('significantLines', () => {
  test('collapses whitespace and drops short lines', () => {
    expect(significantLines('  export   const\tx = 1\n}\n  return x\n')).toEqual([
      'export const x = 1'
    ])
  })
})

describe('indexUpstream', () => {
  test('reads only source files', () => {
    expect(upstream.lines.has('export const answer = 42')).toBe(true)
    expect(upstream.lines.has('export const fromDocs = 1')).toBe(false)
  })
})

describe('groupOf and lineKind', () => {
  test('groups by package, app layer, or top-level folder', () => {
    expect(groupOf('packages/fig/src/x.ts')).toBe('packages/fig')
    expect(groupOf('src/components/a/B.vue')).toBe('src/components')
    expect(groupOf('src/main.ts')).toBe('src')
    expect(groupOf('electron/src/main.ts')).toBe('electron')
    expect(groupOf('vite.config.ts')).toBe('(root)')
  })

  test('separates tests from product code', () => {
    expect(lineKind('packages/core/tests/a.test.ts')).toBe('tests')
    expect(lineKind('src/app/x.spec.ts')).toBe('tests')
    expect(lineKind('tests/helpers/layout.ts')).toBe('tests')
    expect(lineKind('packages/core/src/testing-utils.ts')).toBe('code')
  })
})

describe('measureHeritage', () => {
  test('counts inherited lines wherever the file moved', () => {
    const report = measureHeritage(
      [
        {
          path: 'packages/fig/src/moved.ts',
          source: 'export const answer = 42\nexport const mine = 7'
        },
        { path: 'packages/fig/tests/a.test.ts', source: 'const inherited = true' },
        { path: 'packages/fig/src/notes.md', source: 'export const answer = 42' }
      ],
      upstream
    )
    expect(report.code).toEqual({ lines: 2, inherited: 1, copied: 0 })
    expect(report.tests).toEqual({ lines: 1, inherited: 1, copied: 0 })
    expect(report.groups).toEqual([
      {
        group: 'packages/fig',
        code: { lines: 2, inherited: 1, copied: 0 },
        tests: { lines: 1, inherited: 1, copied: 0 },
        files: 1,
        untouchedFiles: 0
      }
    ])
  })
})

describe('regressions', () => {
  const report = (lines: number, inherited: number): HeritageReport => ({
    upstream: 'abc',
    code: { lines, inherited, copied: 0 },
    tests: { lines: 0, inherited: 0, copied: 0 },
    groups: [],
    blocks: []
  })

  test('fails when a change adds inherited lines and raises the share', () => {
    expect(regressions(report(100, 50), report(110, 60))).toHaveLength(1)
  })

  test('passes when rewritten code is deleted', () => {
    expect(regressions(report(100, 50), report(90, 50))).toEqual([])
  })

  test('passes when new code repeats a common upstream line', () => {
    expect(regressions(report(100, 50), report(200, 51))).toEqual([])
  })

  test('the summary shows the change against the base', () => {
    expect(formatReport(report(100, 40), report(100, 50))).toContain(
      'Product code: **40.0 %** (-10.0)'
    )
  })
})
