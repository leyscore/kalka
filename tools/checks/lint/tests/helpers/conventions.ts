import { beforeAll, expect, test } from 'bun:test'

import { lint, type Finding } from './oxlint.ts'

/**
 * A source alone, or with the path that decides which rules apply to it. Placeholders of template
 * literals are written `#{name}`, so that they do not read as a forgotten template here.
 */
type Example = string | readonly [path: string, source: string]

interface Convention {
  /** Sources the rule reports exactly once. */
  flags: readonly Example[]
  /** Sources next to those that the rule must leave alone. */
  allows: readonly Example[]
}

const pathAndSource = (example: Example): readonly [string, string] =>
  typeof example === 'string' ? ['example.ts', example] : example

/**
 * Declares a test per example, all linted in a single Oxlint run. Each example has a folder of its
 * own, so rules that look at neighboring files or folders see only what the example puts there.
 */
export function describeConventions(conventions: Record<string, Convention>): void {
  const examples = Object.entries(conventions).flatMap(([rule, { allows, flags }]) => [
    ...flags.map((example) => ({ rule, example, flagged: true })),
    ...allows.map((example) => ({ rule, example, flagged: false }))
  ])
  const folderOf = (index: number): string => `example-${index}`
  const findings: Finding[] = []

  beforeAll(async () => {
    const sources = examples.map(({ example }, index) => {
      const [path, source] = pathAndSource(example)
      return [`${folderOf(index)}/${path}`, source.replaceAll('#{', '${')]
    })
    findings.push(...(await lint(Object.keys(conventions), Object.fromEntries(sources))))
  }, 60_000)

  const findingsAt = (index: number, rule: string): Finding[] =>
    findings.filter(
      (finding) => finding.rule === rule && finding.file.startsWith(`${folderOf(index)}/`)
    )

  for (const [index, { example, flagged, rule }] of examples.entries()) {
    const label = typeof example === 'string' ? example : example.join(': ')
    test(`${rule} ${flagged ? 'flags' : 'allows'} ${label}`, () => {
      expect(findingsAt(index, rule)).toHaveLength(flagged ? 1 : 0)
    })
  }
}
