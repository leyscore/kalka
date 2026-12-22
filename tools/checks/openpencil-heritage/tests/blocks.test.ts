import { describe, expect, test } from 'bun:test'

import { codeLines, UpstreamBlocks } from '../src/blocks'
import { indexUpstream, measureHeritage } from '../src/measure'
import { formatReport } from '../src/report'

const line = (name: string) => `const ${name} = read('${name}')`
const source = (...names: string[]) => names.map(line).join('\n')

const FILES = [
  { path: 'src/first.ts', source: source('a', 'b', 'c', 'd', 'e', 'f') },
  { path: 'src/second.ts', source: source('g', 'h', 'i', 'j') }
]
const upstream = new UpstreamBlocks(FILES)
const sizes = (...names: string[]) =>
  upstream.find({ path: 'mine.ts', source: source(...names) }).map(({ lines }) => lines)

describe('codeLines', () => {
  test('leaves imports out and keeps the line numbers', () => {
    const lines = codeLines(
      [
        "import { a } from './a'",
        "import './styles.css'",
        'import {',
        '  somethingLong,',
        "} from './b'",
        "export * from './everything'",
        'pub(crate) use graph::Store;',
        'export const kept = true'
      ].join('\n')
    )
    expect(lines).toEqual([{ text: 'export const kept = true', number: 8 }])
  })
})

describe('UpstreamBlocks', () => {
  test('finds a block of four lines wherever it moved', () => {
    const moved = { path: 'mine.ts', source: source('x', 'c', 'd', 'e', 'f', 'y') }
    expect(upstream.find(moved)).toEqual([
      { path: 'mine.ts', line: 2, lines: 4, upstreamPath: 'src/first.ts' }
    ])
  })

  test('needs four lines in the same order in the same file', () => {
    expect(sizes('a', 'b', 'c')).toEqual([])
    expect(sizes('a', 'x', 'c', 'y', 'e')).toEqual([])
    expect(sizes('f', 'e', 'd', 'c', 'b', 'a')).toEqual([])
    expect(sizes('d', 'e', 'f', 'g', 'h', 'i')).toEqual([])
  })

  test('sees through one line changed, added or removed', () => {
    expect(sizes('a', 'b', 'x', 'd', 'e')).toEqual([4])
    expect(sizes('a', 'b', 'x', 'c', 'd')).toEqual([4])
    expect(sizes('a', 'b', 'd', 'e')).toEqual([4])
  })

  test('does not see through two', () => {
    expect(sizes('a', 'b', 'x', 'y', 'e', 'f')).toEqual([])
    expect(sizes('a', 'x', 'c', 'y', 'e', 'f')).toEqual([])
  })

  test('keeps two copies apart', () => {
    expect(sizes('a', 'b', 'c', 'd', 'x', 'y', 'g', 'h', 'i', 'j')).toEqual([4, 4])
  })
})

test('the report shows the copied lines beside the identical ones', () => {
  const mine = { path: 'src/app/mine.ts', source: source('a', 'b', 'c', 'd', 'x', 'y', 'g', 'z') }
  const report = measureHeritage([mine], indexUpstream(FILES, 'abc'))
  expect(report.code).toEqual({ lines: 8, inherited: 5, copied: 4 })

  const markdown = formatReport(report, undefined, 1)
  expect(markdown).toContain('Product code: **62.5 %**, of which in copied blocks **50.0 %**')
  expect(markdown).toContain('| 4 | `src/app/mine.ts:1` | `src/first.ts` |')
  expect(formatReport(report)).not.toContain('Longest copied blocks')
})
