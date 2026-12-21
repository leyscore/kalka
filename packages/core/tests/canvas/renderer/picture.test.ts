import { expect, test } from 'bun:test'

import { BLUE, effect, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'
import type { SkPicture } from 'canvaskit-wasm'

const noDrawing = { bounds: new Float32Array([0, 0, 10, 10]), draw: () => undefined }

test('pictures last until their layer, the layer they follow or the fonts change', async () => {
  await withStage(({ renderer: { pictures } }) => {
    const get = (id: string, fonts = 1, follows?: string): SkPicture =>
      pictures.get(id, fonts, () => ({ ...noDrawing, follows }))
    const parent = get('parent', 1, 'child')
    const other = get('other')
    expect(get('parent', 1, 'child')).toBe(parent)

    pictures.drop('child')
    expect(parent.isDeleted()).toBe(true)
    expect(other.isDeleted()).toBe(false)

    const refreshed = get('other', 2)
    expect(other.isDeleted()).toBe(true)
    pictures.clear()
    expect(refreshed.isDeleted()).toBe(true)
  })
})

test('a layer is drawn as it is now once its picture was dropped', async () => {
  await withStage((stage) => {
    const node = stage.add('RECTANGLE', {
      width: 40,
      height: 40,
      fills: [solid(RED)],
      effects: [effect('DROP_SHADOW', { offset: { x: 50, y: 0 } })]
    })
    expect(stage.draw().at(20, 20)).toEqual([255, 0, 0, 255])
    stage.graph.updateNode(node.id, { fills: [solid(BLUE)] })
    stage.renderer.invalidateNodePicture(node.id)
    expect(stage.draw().at(20, 20)).toEqual([0, 0, 255, 255])
  })
})

test('an edit that leaves the letters alone keeps what shaping them showed', async () => {
  await withStage(({ renderer }) => {
    const seen: unknown[] = []
    renderer.textPreparationCache.deleteNode = (id, options) => void seen.push([id, options])
    renderer.invalidateNodePicture('text')
    renderer.invalidateNodePicture('text', ['width', 'height', 'x'])
    renderer.invalidateNodePicture('text', ['width', 'text'])
    expect(seen).toEqual([
      ['text', { keepShaping: false }],
      ['text', { keepShaping: true }],
      ['text', { keepShaping: false }]
    ])
  })
})
