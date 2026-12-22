import { expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'

import { exportCanvasGuides, importCanvasGuides } from '@kalka/fig/node-change'

const FIGMA = guid(456, 123)

test('a guide of Figma keeps its GUID, there and back', () => {
  const saved = [{ axis: 'X' as const, offset: 42, guid: FIGMA }]
  const guides = importCanvasGuides(saved)
  expect(guides).toEqual([{ id: 'fig-guide:123:456', axis: 'x', position: 42, figGuid: FIGMA }])
  expect(exportCanvasGuides(guides)).toEqual(saved)
})

test('a guide with a broken GUID, or drawn in Kalka, has none', () => {
  const broken = { sessionID: 'bad', localID: null }
  expect(importCanvasGuides([{ axis: 'X', offset: 10, guid: broken }])).toEqual([
    { id: 'guide:0', axis: 'x', position: 10 }
  ])
  expect(exportCanvasGuides([{ id: 'guide:new', axis: 'y', position: 12 }])).toEqual([
    { axis: 'Y', offset: 12 }
  ])
})
