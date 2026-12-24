import { describe, expect, test } from 'bun:test'

import { formatDelta, parseReport, renderMarkdown, type BenchReport } from '#engine-bench/report'

function report(label: string, openMs: number): BenchReport {
  return {
    format: 'kalka-engine-bench/1',
    label,
    commit: 'abc1234567',
    createdAt: '2026-12-20T00:00:00.000Z',
    machine: { cpu: 'Test CPU', cores: 4, memoryGiB: 16, os: 'linux', bun: '1.4.4' },
    runs: 3,
    documents: [
      {
        name: 'generated-20k',
        layers: 22_167,
        open: {
          medianMs: openMs,
          minMs: openMs - 100,
          runsMs: [openMs],
          heapMiB: 150,
          heapKiBPerLayer: 7
        },
        kalka: { writeMedianMs: 2600, readMedianMs: 1800, folderMiB: 13.1, files: 5 }
      }
    ]
  }
}

describe('formatDelta', () => {
  test('signs the relative change', () => {
    expect(formatDelta(2000, 1000)).toBe('-50.0 %')
    expect(formatDelta(1000, 1100)).toBe('+10.0 %')
    expect(formatDelta(0, 0)).toBe('0 %')
  })
})

describe('renderMarkdown', () => {
  test('prints every measured figure, and only those', () => {
    const markdown = renderMarkdown(report('main', 2150))
    expect(markdown).toContain('| Open (median) | 2.15 s |')
    expect(markdown).toContain('| .kalka read | 1.80 s |')
    expect(markdown).not.toContain('Stage:')
  })

  test('compares with a baseline document of the same name', () => {
    const markdown = renderMarkdown(report('branch', 1075), report('main', 2150))
    expect(markdown).toContain('Compared with main')
    expect(markdown).toContain('| Open (median) | 2.15 s | 1.07 s | -50.0 % |')
  })
})

describe('parseReport', () => {
  test('reads back what the bench saves', () => {
    const saved = report('main', 2150)
    expect(parseReport(JSON.stringify(saved))).toEqual(saved)
  })

  test('rejects another file', () => {
    expect(() => parseReport('{"format":"other"}')).toThrow('Not an engine bench report')
  })
})
