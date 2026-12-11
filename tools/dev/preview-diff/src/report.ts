import type { ArtboardResult } from './compare'

/** The share of artboards a replay may differ on, by more than {@link DIFF_TARGET_PERCENT}. */
export const DIFF_TARGET_PERCENT = 0.5

export interface DiffSummary {
  artboards: number
  /** Artboards a display list describes whole, without a Chromium picture standing in. */
  described: number
  /** Of those, how many differ from Chromium's picture by at most the target, in percent. */
  withinTargetPercent: number
  medianDiffPercent: number
  p95DiffPercent: number
  worstDiffPercent: number
  /** What lists could not describe, with how many artboards each kept from being described. */
  unsupported: Record<string, number>
  medianSnapshotMs: number
  medianDrawMs: number
  /** All lists together as JSON, in bytes. */
  listBytes: number
}

/** The value a share `q` of `values` lie at or below; 0 for none. */
export function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]
}

export function summarize(
  results: readonly ArtboardResult[],
  target = DIFF_TARGET_PERCENT
): DiffSummary {
  const described = results.filter((result) => result.unsupported.length === 0)
  const diffs = described.flatMap((result) =>
    result.diffPercent === null ? [] : [result.diffPercent]
  )
  const unsupported: Record<string, number> = {}
  for (const result of results) {
    for (const reason of result.unsupported) unsupported[reason] = (unsupported[reason] ?? 0) + 1
  }
  const within = diffs.filter((diff) => diff <= target).length
  return {
    artboards: results.length,
    described: described.length,
    withinTargetPercent: diffs.length > 0 ? (100 * within) / diffs.length : 0,
    medianDiffPercent: quantile(diffs, 0.5),
    p95DiffPercent: quantile(diffs, 0.95),
    worstDiffPercent: quantile(diffs, 1),
    unsupported,
    medianSnapshotMs: quantile(
      results.map((result) => result.snapshotMs),
      0.5
    ),
    medianDrawMs: quantile(
      results.map((result) => result.drawMs),
      0.5
    ),
    listBytes: results.reduce((total, result) => total + result.bytes, 0)
  }
}

/** The summary and the artboards that differ most, as Markdown. */
export function markdownReport(
  title: string,
  scale: number,
  results: readonly ArtboardResult[],
  target = DIFF_TARGET_PERCENT
): string {
  const summary = summarize(results, target)
  const fixed = (value: number, digits = 2) => value.toFixed(digits)
  const worst = [...results]
    .filter((result) => result.diffPercent !== null)
    .sort((a, b) => (b.diffPercent ?? 0) - (a.diffPercent ?? 0))
    .slice(0, 10)
  const reasons = Object.entries(summary.unsupported)
    .sort(([, a], [, b]) => b - a)
    .map(([reason, count]) => `- \`${reason}\`: ${count}`)
  return [
    `# Display list against Chromium: ${title}`,
    '',
    `Drawn at ${scale} device pixels per CSS pixel. A pixel differs when pixelmatch says so at its default threshold, anti-aliasing included.`,
    '',
    `- Artboards: ${summary.artboards}`,
    `- Described whole by a display list: ${summary.described}`,
    `- Within ${target} % of Chromium's pixels: ${fixed(summary.withinTargetPercent, 1)} % of those`,
    `- Differing pixels: median ${fixed(summary.medianDiffPercent, 3)} %, 95th percentile ${fixed(summary.p95DiffPercent, 3)} %, worst ${fixed(summary.worstDiffPercent, 3)} %`,
    `- Snapshot by Chromium: median ${fixed(summary.medianSnapshotMs, 0)} ms an artboard, page load included`,
    `- Replay by CanvasKit: median ${fixed(summary.medianDrawMs, 1)} ms an artboard, text shaping included`,
    `- All lists as JSON: ${fixed(summary.listBytes / 1024 / 1024)} MiB`,
    '',
    '## Not described',
    '',
    ...(reasons.length > 0 ? reasons : ['Nothing.']),
    '',
    '## Differing most',
    '',
    '| Artboard | Size | Differing pixels | Text drift |',
    '| --- | --- | --- | --- |',
    ...worst.map(
      (result) =>
        `| ${result.name} | ${result.width}×${result.height} | ${fixed(result.diffPercent ?? 0, 3)} % | ${fixed(result.textDrift)} px |`
    ),
    ''
  ].join('\n')
}
