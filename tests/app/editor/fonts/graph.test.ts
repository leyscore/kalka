import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test'

import { fontManager } from '@kalka/core/text'
import { SceneGraph } from '@kalka/scene-graph'

import { ensureGraphFonts } from '@/app/editor/fonts'

import { repoPath } from '#tests/helpers/paths'

const standIns = spyOn(fontManager, 'ensureFallbackPack')

beforeAll(async () => {
  const inter = await Bun.file(repoPath('public/Inter-Regular.ttf')).arrayBuffer()
  fontManager.markLoaded('Inter', 'Regular', inter)
  return () => standIns.mockRestore()
})
afterEach(() => standIns.mockReset())

/** A text drawn before, with the picture of it. */
function drawnText(text: string) {
  const graph = new SceneGraph()
  const { id } = graph.createNode('TEXT', graph.getPages()[0].id, {
    text,
    fontFamily: 'Inter',
    textPicture: new Uint8Array([1, 2, 3])
  })
  return { graph, id, isDrawn: () => graph.getNode(id)?.textPicture !== null }
}

test('finds a stand-in for the characters a font lacks, and draws the text again', async () => {
  standIns.mockResolvedValue({ cjk: ['Noto Sans SC'], arabic: [] })
  const { graph, id, isDrawn } = drawnText('你好世界')
  let redrawn = 0
  const renderer = { invalidateAllPictures: () => redrawn++ }
  expect(await ensureGraphFonts(graph, [id], renderer)).toBe(true)
  expect(standIns.mock.calls[0]?.[0]).toEqual(['cjk-sc'])
  expect(isDrawn()).toBe(false)
  expect(redrawn).toBe(1)
})

test('keeps the picture when no stand-in was found', async () => {
  standIns.mockResolvedValue({ cjk: [], arabic: [] })
  const { graph, id, isDrawn } = drawnText('你好')
  expect(await ensureGraphFonts(graph, [id])).toBe(true)
  expect(isDrawn()).toBe(true)
})

test('leaves alone a text whose font has it all', async () => {
  const { graph, id, isDrawn } = drawnText('Hello')
  expect(await ensureGraphFonts(graph, [id])).toBe(false)
  expect(standIns).not.toHaveBeenCalled()
  expect(isDrawn()).toBe(true)
})
