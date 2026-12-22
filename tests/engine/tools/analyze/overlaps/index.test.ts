import { describe, expect, test } from 'bun:test'

import type { OverlapScope, OverlapSeverity } from '@kalka/core/tools/analyze/overlaps'

import { OverlapScene } from './helpers'

describe('what counts as an overlap', () => {
  test('two siblings that cross', () => {
    const scene = new OverlapScene()
    const inside = scene.add('FRAME', 'Parent', [0, 0, 200, 200])
    scene.cross('R', { inside })
    expect(scene.found({ scope: 'same-parent' })).toEqual(['sibling-overlap: R1, R2'])
  })

  test('not siblings apart, nor a layer over the frame it is in', () => {
    const scene = new OverlapScene()
    scene.rect('Far', [400, 400, 50, 50])
    const inside = scene.add('FRAME', 'Parent', [0, 0, 200, 200])
    scene.rect('Child', [0, 0, 100, 100], { inside })
    expect(scene.report().summary.overlapCount).toBe(0)
  })

  test('siblings that only cross once rotated', () => {
    const scene = new OverlapScene()
    scene.rect('Flat', [0, 0, 100, 20])
    scene.rect('Below', [0, 25, 100, 20])
    expect(scene.found()).toEqual([])

    scene.rect('Turned', [0, 0, 100, 20], { rotation: 45 })
    expect(scene.found()).toContainEqual(expect.stringContaining('Flat, Turned'))
  })

  test('a larger layer on top of a smaller one, as an overlay that says what it covers', () => {
    const scene = new OverlapScene()
    scene.rect('Badge', [10, 10, 10, 10])
    scene.rect('Backdrop', [0, 0, 100, 100])
    const overlay = scene.report().overlaps.find(({ category }) => category === 'overlay')
    expect(overlay?.message).toContain('"Backdrop" appears to be an overlay covering "Badge"')
  })

  test('text too wide for its frame, unless the frame clips it', () => {
    const wide = (clipsContent: boolean) => {
      const scene = new OverlapScene()
      const inside = scene.add('FRAME', 'Frame', [0, 0, 80, 80], { clipsContent })
      scene.add('TEXT', 'Wide', [0, 0, 200, 20], { inside })
      return scene.found()
    }
    expect(wide(false)).toEqual(['parent-overflow: Frame, Wide'])
    expect(wide(true)).toEqual([])
  })

  test('a layer wholly outside its frame, by all of its area', () => {
    const scene = new OverlapScene()
    const inside = scene.add('FRAME', 'Frame', [0, 0, 100, 100])
    scene.rect('Stray', [200, 0, 50, 50], { inside })
    const { overlaps } = scene.report()
    expect(overlaps).toHaveLength(1)
    expect(overlaps[0]).toMatchObject({ category: 'parent-overflow', area: 2500, ratio: 1 })
  })
})

describe('layers left out unless asked for', () => {
  test.each([
    ['hidden', { visible: false }, { include_hidden: true }],
    ['locked', { locked: true }, { include_locked: true }],
    ['absolutely positioned', { layoutPositioning: 'ABSOLUTE' }, { include_absolute: true }]
  ] as const)('%s', (_, state, asked) => {
    const scene = new OverlapScene()
    scene.rect('Plain', [0, 0, 100, 100])
    scene.rect('Special', [50, 50, 100, 100], state)
    expect(scene.found()).toEqual([])
    expect(scene.found(asked)).toEqual(['sibling-overlap: Plain, Special'])
  })

  test.each([
    ['hidden', { visible: false }, { include_hidden: true }],
    ['locked', { locked: true }, { include_locked: true }]
  ] as const)('those in a %s frame', (_, state, asked) => {
    const scene = new OverlapScene()
    const inside = scene.add('FRAME', 'Parent', [0, 0, 200, 200], state)
    scene.cross('R', { inside })
    expect(scene.found()).toEqual([])
    expect(scene.found(asked)).toEqual(['sibling-overlap: R1, R2'])
  })
})

describe('scope', () => {
  /** Crossed pairs on the page and in each of two frames, one of which reaches into the other. */
  function nested() {
    const scene = new OverlapScene()
    const left = scene.add('FRAME', 'Left', [300, 300, 200, 200])
    const right = scene.add('FRAME', 'Right', [600, 300, 200, 200])
    scene.cross('Top')
    scene.cross('L', { inside: left })
    scene.cross('R', { inside: right })
    return { scene, left, right }
  }

  test('same-parent keeps to layers of one parent', () => {
    expect(nested().scene.found({ scope: 'same-parent', category: 'sibling-overlap' })).toEqual([
      'sibling-overlap: L1, L2',
      'sibling-overlap: R1, R2',
      'sibling-overlap: Top1, Top2'
    ])
  })

  test('top-level keeps to the layers right on the page', () => {
    expect(nested().scene.found({ scope: 'top-level' })).toEqual(['sibling-overlap: Top1, Top2'])
  })

  test('inside-parent keeps to those that are not', () => {
    expect(nested().scene.found({ scope: 'inside-parent' })).toEqual([
      'sibling-overlap: L1, L2',
      'sibling-overlap: R1, R2'
    ])
  })

  test('cross-parent keeps to layers of two parents', () => {
    const { scene, left, right } = nested()
    scene.rect('FromLeft', [150, 160, 110, 30], { inside: left })
    scene.rect('FromRight', [-60, 160, 100, 30], { inside: right })
    expect(scene.found({ scope: 'cross-parent', category: 'sibling-overlap' })).toEqual([
      'sibling-overlap: FromLeft, FromRight'
    ])
  })

  test('an overflow belongs inside its parent', () => {
    const scene = new OverlapScene()
    const inside = scene.add('FRAME', 'Frame', [0, 0, 80, 80])
    scene.add('TEXT', 'Wide', [0, 0, 200, 20], { inside })
    expect(scene.found({ scope: 'top-level' })).toEqual([])
    expect(scene.found({ scope: 'inside-parent' })).toEqual(['parent-overflow: Frame, Wide'])
  })

  test('is read whatever its case or the space around it, as is the severity', () => {
    const scene = new OverlapScene()
    scene.cross('R')
    const found = ['sibling-overlap: R1, R2']
    expect(scene.found({ scope: 'SAME-PARENT' as OverlapScope })).toEqual(found)
    const scope = '  same-parent  ' as OverlapScope
    expect(scene.found({ scope })).toEqual(found)
    expect(scene.found({ scope, severity: '  minor  ' as OverlapSeverity })).toEqual(found)
  })
})

describe('narrowing the report', () => {
  test('to the layers of a type', () => {
    const scene = new OverlapScene()
    scene.cross('R')
    for (const name of ['Label', 'Note']) scene.add('TEXT', name, [50, 50, 100, 100])
    expect(scene.found({ type: 'TEXT' })).toEqual([expect.stringContaining('Label, Note')])
  })

  test('to overlaps of an area or a share of the smaller layer', () => {
    const scene = new OverlapScene()
    scene.cross('R')
    expect(scene.found({ min_area: 2500 })).toHaveLength(1)
    expect(scene.found({ min_area: 2501 })).toEqual([])
    expect(scene.found({ min_ratio: 0.1 })).toHaveLength(1)
    expect(scene.found({ min_ratio: 0.5 })).toEqual([])
  })

  test.each([
    [2, 2],
    [0, 0],
    [-3, 0]
  ])('to a limit of %i, while the summary counts everything', (limit, listed) => {
    const scene = new OverlapScene()
    const inside = scene.add('FRAME', 'Frame', [0, 0, 200, 200])
    for (const name of ['A', 'B', 'C', 'D']) scene.rect(name, [0, 0, 100, 100], { inside })

    const { overlaps, summary } = scene.report({ scope: 'inside-parent', limit })
    expect(overlaps).toHaveLength(listed)
    expect(summary.overlapCount).toBeGreaterThan(2)
    for (const counts of [summary.byCategory, summary.bySeverity]) {
      const total = Object.values(counts).reduce((sum, count) => sum + count, 0)
      expect(total).toBe(summary.overlapCount)
    }
  })
})
