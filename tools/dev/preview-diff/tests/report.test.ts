import { expect, test } from 'bun:test'

import type { ArtboardResult } from '#preview-diff/compare'
import { declaredFonts } from '#preview-diff/pages'
import { markdownReport, quantile, summarize } from '#preview-diff/report'

function result(
  name: string,
  diffPercent: number | null,
  unsupported: string[] = []
): ArtboardResult {
  return {
    name,
    width: 100,
    height: 50,
    ops: 3,
    bytes: 1024,
    unsupported,
    diffPercent,
    textDrift: 0.01,
    snapshotMs: 100,
    convertMs: 1,
    drawMs: 5
  }
}

test('a quantile is the value that share of the values lie at or below', () => {
  expect(quantile([], 0.5)).toBe(0)
  expect(quantile([3, 1, 2], 0.5)).toBe(2)
  expect(quantile([1, 2, 3, 4], 0.95)).toBe(4)
  expect(quantile([1, 2, 3, 4], 0)).toBe(1)
})

test('counts only artboards a list describes whole against the target', () => {
  const summary = summarize([
    result('a', 0.2),
    result('b', 0.4),
    result('c', 0.9),
    result('d', 12, ['filter']),
    result('e', 3, ['filter', 'font:Nowhere'])
  ])
  expect(summary.artboards).toBe(5)
  expect(summary.described).toBe(3)
  expect(summary.withinTargetPercent).toBeCloseTo(66.67, 1)
  expect(summary.worstDiffPercent).toBe(0.9)
  expect(summary.unsupported).toEqual({ filter: 2, 'font:Nowhere': 1 })
  expect(summary.listBytes).toBe(5 * 1024)
})

test('the report lists the artboards that differ most first', () => {
  const report = markdownReport('doc.fig', 1, [result('small', 0.1), result('large', 0.8)])
  expect(report.indexOf('| large |')).toBeLessThan(report.indexOf('| small |'))
  expect(report).toContain('Within 0.5 % of Chromium')
})

test('reads the font files a stylesheet declares', () => {
  const css =
    '@font-face { font-family: "Inter"; src: url("fonts/inter-700-normal.woff2") format("woff2"); font-weight: 700; font-style: normal; }' +
    '@font-face{font-family:Lora;src:url(fonts/lora-400-italic.woff2);font-style:italic}body{margin:0}'
  expect(declaredFonts(css)).toEqual([
    { family: 'Inter', weight: 700, italic: false, url: 'fonts/inter-700-normal.woff2' },
    { family: 'Lora', weight: 400, italic: true, url: 'fonts/lora-400-italic.woff2' }
  ])
})
