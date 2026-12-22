import { describe, expect, test } from 'bun:test'

import {
  AUTO_LAYOUT_GRID_COUNT,
  layoutGuideLines,
  layoutGuideSections
} from '@kalka/scene-graph/layout-guides'

const FRAME = { width: 100, height: 100 }

describe('the layout guides of a frame', () => {
  test('are a whole number of sections', () => {
    const columns = { pattern: 'COLUMNS', count: 2.8, sectionSize: 10 } as const
    expect(layoutGuideSections(FRAME, columns)).toHaveLength(2)
  })

  test('are never so many that drawing them would hang', () => {
    const columns = {
      pattern: 'COLUMNS',
      count: Number.MAX_SAFE_INTEGER,
      sectionSize: 0.001
    } as const
    expect(layoutGuideSections(FRAME, columns)).toHaveLength(10_000)
    const grid = { pattern: 'GRID', sectionSize: Number.MIN_VALUE } as const
    expect(layoutGuideLines(FRAME, grid)).toHaveLength(20_000)
  })

  // Measured on Figma desktop 126's canvas: 40 px columns, a 10 px gutter, a 300 px frame.
  test('an Auto count fits as many sections as the frame holds, offset once from its edge', () => {
    const auto = (alignment: 'MIN' | 'CENTER' | 'MAX', offset: number) =>
      layoutGuideSections(
        { width: 300, height: 200 },
        {
          pattern: 'STRIPES',
          axis: 'X',
          type: alignment,
          numSections: AUTO_LAYOUT_GRID_COUNT,
          sectionSize: 40,
          gutterSize: 10,
          offset
        }
      ).map((section) => [section.start, section.end])
    const from = (start: number) =>
      Array.from({ length: 6 }, (_, index) => [start + index * 50, start + index * 50 + 40])
    expect(auto('MIN', 7)).toEqual(from(7))
    expect(auto('CENTER', 0)).toEqual(from(5))
    expect(auto('MAX', 7)).toEqual(from(3))
    expect(
      layoutGuideSections(
        { width: 300, height: 200 },
        { pattern: 'COLUMNS', alignment: 'MIN', count: Infinity, sectionSize: 40, gutterSize: 10 }
      )
    ).toHaveLength(6)
  })
})
