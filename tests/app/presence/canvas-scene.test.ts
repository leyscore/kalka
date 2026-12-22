import { describe, expect, test } from 'bun:test'

import { attachCanvasScene, canvasScenesSettled } from '@/app/presence/canvas-scene'

import { documentsPerTest } from '#tests/helpers/editor/stores'

const openDocument = documentsPerTest()

function scene(settled: () => boolean) {
  return {
    reveal: () => undefined,
    hold: () => undefined,
    release: () => undefined,
    projector: null,
    get settled() {
      return settled()
    }
  }
}

describe('canvas scene settlement', () => {
  test('is unknown without a DOM scene, and settled once every pane is', () => {
    const store = openDocument()
    expect(canvasScenesSettled(store)).toBeNull()

    let second = false
    attachCanvasScene(
      store,
      scene(() => true)
    )
    const detach = attachCanvasScene(
      store,
      scene(() => second)
    )
    expect(canvasScenesSettled(store)).toBe(false)
    second = true
    expect(canvasScenesSettled(store)).toBe(true)
    detach()
    expect(canvasScenesSettled(store)).toBe(true)
  })
})
