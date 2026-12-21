import { describe, expect, test } from 'bun:test'

import type { LayoutGrid } from '@kalka/scene-graph'
import { AUTO_LAYOUT_GRID_COUNT } from '@kalka/scene-graph/layout-guides'

import { guideView, withAlignment, withPattern } from '@/components/properties/layout/guides/model'

const fromFile: LayoutGrid = {
  visible: true,
  axis: 'Y',
  type: 'CENTER',
  numSections: AUTO_LAYOUT_GRID_COUNT,
  sectionSize: 40
}

describe('layout guides', () => {
  test('reads a guide stored in the shape of a .fig file', () => {
    expect(guideView(fromFile)).toMatchObject({
      pattern: 'ROWS',
      alignment: 'CENTER',
      autoCount: true,
      size: 40,
      gutter: 0,
      hidden: false
    })
  })

  test('columns made from a grid get the fields they lack', () => {
    expect(withPattern({ visible: true, pattern: 'GRID', sectionSize: 8 }, 'COLUMNS')).toEqual({
      pattern: 'COLUMNS',
      axis: 'X',
      alignment: 'STRETCH',
      offset: 0,
      count: 5,
      gutterSize: 20
    })
  })

  test('a grid made from columns keeps their size, or gets one', () => {
    const columns: LayoutGrid = { visible: true, pattern: 'COLUMNS', sectionSize: 0 }
    expect(withPattern(columns, 'GRID').sectionSize).toBe(10)
    expect(withPattern({ ...columns, sectionSize: 32 }, 'GRID').sectionSize).toBe(32)
  })

  test('stretching as many sections as fit gives them a number', () => {
    expect(withAlignment(fromFile, 'STRETCH')).toEqual({
      alignment: 'STRETCH',
      type: 'STRETCH',
      count: 5
    })
    expect(withAlignment({ ...fromFile, numSections: 3 }, 'STRETCH').count).toBeUndefined()
    expect(withAlignment(fromFile, 'MAX').count).toBeUndefined()
  })
})
