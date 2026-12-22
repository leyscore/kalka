import { describe, expect, test } from 'bun:test'

import type { AnalyzeOverlapsResult } from '@kalka/core/tools/analyze/overlaps'

import { Workbench } from '#tests/helpers/workbench'

import { OverlapScene } from './helpers'

/** A scene with a second page, and a crossed pair on every page named. */
function twoPages(crossedOn: Array<'first' | 'second'>, secondName = 'Page 2') {
  const scene = new OverlapScene()
  const second = scene.graph.addPage(secondName).id
  if (crossedOn.includes('first')) scene.cross('First')
  if (crossedOn.includes('second')) scene.cross('Second', { inside: second })
  return { scene, second }
}

describe('the page that overlaps are looked for on', () => {
  const ON_FIRST = ['sibling-overlap: First1, First2']
  const ON_SECOND = ['sibling-overlap: Second1, Second2']

  test('is the first one, or the one named', () => {
    const { scene } = twoPages(['first', 'second'])
    expect(scene.found()).toEqual(ON_FIRST)
    expect(scene.found({ page: 'Page 1' })).toEqual(ON_FIRST)
    expect(scene.found({ page: 'Page 2' })).toEqual(ON_SECOND)
  })

  test('finds nothing when no page has the name', () => {
    const { overlaps, summary } = twoPages(['first', 'second']).scene.report({ page: 'Missing' })
    expect(overlaps).toEqual([])
    expect(summary.overlapCount).toBe(0)
  })

  test('is told apart by id when two share a name', () => {
    const { scene, second } = twoPages(['second'], 'Page 1')
    expect(scene.found({ page: 'Page 1' })).toEqual([])
    expect(scene.found({ page_id: scene.page })).toEqual([])
    expect(scene.found({ page_id: second })).toEqual(ON_SECOND)
  })

  test('is the current one for the tool, unless it is given another', () => {
    const { scene, second } = twoPages(['second'])
    const bench = new Workbench(scene.graph)
    const count = (args?: { page: string }) =>
      bench.run<AnalyzeOverlapsResult>('analyze_overlaps', args).summary.overlapCount

    expect(bench.figma.currentPageId).toBe(scene.page)
    expect(count()).toBe(0)
    expect(count({ page: 'Page 2' })).toBe(1)
    bench.figma.currentPage = bench.figma.wrapNode(second)
    expect(count()).toBe(1)
  })
})
