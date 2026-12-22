import { beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { firstPageId } from '#core-tests/helpers/scene'

import { exportFigFile, initCodec, parseFigFile } from '@kalka/core'
import { SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'

beforeAll(initCodec)

/** A text as it is after a trip through a `.fig` file. */
async function savedAndOpened(props: Partial<SceneNode>): Promise<SceneNode> {
  const graph = new SceneGraph()
  graph.createNode('TEXT', firstPageId(graph), { text: 'Hello', fontFamily: 'Inter', ...props })
  const opened = await parseFigFile(Uint8Array.from(await exportFigFile(graph)).buffer)
  return expectDefined([...opened.getAllNodes()].find(({ type }) => type === 'TEXT'))
}

test('a .fig file names families as Figma does', async () => {
  const families: Array<[string, string]> = [
    ['Inter', 'Inter'],
    ['DM Sans 9pt', 'DM Sans'],
    ['Roboto Variable', 'Roboto']
  ]
  for (const [fontFamily, saved] of families)
    expect((await savedAndOpened({ fontFamily })).fontFamily).toBe(saved)
})

test('text without a fill is saved black, as Figma draws it', async () => {
  const { fills } = await savedAndOpened({})
  expect(fills).toMatchObject([{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }])

  const gold: Fill = {
    type: 'SOLID',
    color: { r: 0.96, g: 0.72, b: 0, a: 1 },
    opacity: 1,
    visible: true
  }
  const [saved, ...others] = (await savedAndOpened({ fills: [gold] })).fills
  expect(others).toEqual([])
  expect(saved.color?.r).toBeCloseTo(0.96)
  expect(saved.color?.g).toBeCloseTo(0.72)
})
