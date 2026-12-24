import { describe, expect, test } from 'bun:test'

import { parseGoldPreviewFixture } from '#core-tests/helpers/fig/fixtures'
import { stacked } from '#core-tests/helpers/sketch'
import { HEAVY_TEST_TIMEOUT_MS } from '#core-tests/helpers/test-utils'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { createEditor } from '#core/editor'
import { computeAllLayouts } from '#core/layout'

const SENTENCE = 'The museum opens at nine and closes when the last visitor has left the garden'

/** Text alone in a frame that keeps its size, laid out. */
function placed(frame: Partial<SceneNode>, text: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const parent = graph.createNode('FRAME', graph.getPages()[0].id, {
    ...stacked('VERTICAL', 'FIXED', 'FIXED'),
    width: 260,
    height: 400,
    ...frame
  })
  const layer = graph.createNode('TEXT', parent.id, { fontSize: 15, lineHeight: 21, ...text })
  computeAllLayouts(graph)
  return layer
}

describe('the box of a text', () => {
  test('that sizes itself follows its words, not the box it starts with', () => {
    const short = placed(
      {},
      { text: 'Hi', width: 100, height: 100, textAutoResize: 'WIDTH_AND_HEIGHT' }
    )
    const long = placed({}, { text: 'Hi there', textAutoResize: 'WIDTH_AND_HEIGHT' })
    expect(short.height).toBe(21)
    expect(short.width).toBeWithin(5, 30)
    expect(long.width).toBeGreaterThan(short.width + 15)
  })

  test('of a set width is as tall as its lines', () => {
    const wide = placed({}, { text: SENTENCE, width: 260, height: 9, textAutoResize: 'HEIGHT' })
    const narrow = placed({}, { text: SENTENCE, width: 100, height: 9, textAutoResize: 'HEIGHT' })
    expect([wide.width, narrow.width]).toEqual([260, 100])
    expect([wide.height % 21, narrow.height % 21]).toEqual([0, 0])
    expect(wide.height).toBeGreaterThan(21)
    expect(narrow.height).toBeGreaterThan(wide.height)
  })

  test('stretches to its column when it fills it', () => {
    const padding = { paddingLeft: 30, paddingRight: 10 }
    const fills = { layoutAlignSelf: 'STRETCH', textAutoResize: 'HEIGHT', width: 77 } as const
    expect(placed(padding, { ...fills, text: SENTENCE }).width).toBe(220)
  })

  test('stays as it is when it is fixed', () => {
    const text = placed({}, { text: SENTENCE, width: 130, height: 35, textAutoResize: 'NONE' })
    expect([text.width, text.height]).toEqual([130, 35])
  })
})

describe('an opened file', () => {
  // The platform shapes the letters: on macOS a line can come out up to a pixel off what Figma saved.
  const NEAR = 1

  test(
    'keeps the boxes its texts were saved with',
    async () => {
      const { graph } = await parseGoldPreviewFixture()
      const editor = createEditor({ graph, skipInitialGraphSetup: true })
      const boxes = [
        ["World's largest", 444, 73],
        ['Preline UI Figma - crafted with Tailwind CSS styles', 439, 22],
        ['Preline UI Figma is the largest free design system for Figma', 878, 60]
      ] as const
      const texts = boxes.map(([start]) => {
        const found = graph.nodesOfType('TEXT').find(({ text }) => text.startsWith(start))
        if (!found) throw new Error(`No text starts with ${start}`)
        return found.id
      })
      const sizes = () => texts.map((id) => graph.getNode(id)).map((it) => [it?.width, it?.height])
      expect(sizes()).toEqual(boxes.map(([, width, height]) => [width, height]))

      await editor.switchPage(graph.getPages()[0].id)
      for (const [at, [width, height]] of sizes().entries()) {
        expect(Math.abs((width ?? 0) - boxes[at][1])).toBeLessThanOrEqual(NEAR)
        expect(Math.abs((height ?? 0) - boxes[at][2])).toBeLessThanOrEqual(NEAR)
      }
    },
    { timeout: HEAVY_TEST_TIMEOUT_MS }
  )

  test(
    'keeps a toolbar where it was beside a hidden field',
    async () => {
      const { graph } = await parseGoldPreviewFixture()
      const [page] = graph.getPages()
      const [cover] = graph.getChildren(page.id)
      const down = (parent: SceneNode, name: string) => {
        const child = graph.getChildren(parent.id).find((layer) => layer.name === name)
        if (!child) throw new Error(`No ${name} in ${parent.name}`)
        return child
      }
      const row = ['_WYSIWYG-editor', '_on-text-WYSIWYG-toolbar', 'Toolbar'].reduce(down, cover)
      expect(down(row, 'Input').visible).toBe(false)
      const toolbar = down(row, 'Toolbar')
      expect(toolbar.x).toBe(8)
      computeAllLayouts(graph, page.id)
      expect([toolbar.x, toolbar.y]).toEqual([8, 8])
    },
    { timeout: HEAVY_TEST_TIMEOUT_MS }
  )
})
