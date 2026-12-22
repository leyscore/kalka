import { afterEach, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { createCanvasPreview } from '@/app/ai/preview/canvas'
import { previewFocus } from '@/app/ai/preview/focus'
import { createEditorStore } from '@/app/editor/session'
import { scenePreviews } from '@/app/presence/canvas-scene'
import { MAX_OUTLINE } from '@/app/presence/schema'

import { expectDefined } from '#tests/helpers/assert'

/** Layers on a page of their own, for the focus of what was drawn last. */
function drawn(draw: (graph: SceneGraph, pageId: string) => string[]) {
  const graph = new SceneGraph()
  const pageId = expectDefined(graph.getPages()[0], 'page').id
  return previewFocus({ graph, renderedIds: draw(graph, pageId) })
}

describe('where the agent points while it draws', () => {
  test('at the trailing corner of the newest layer, outlining it and the whole drawing', () => {
    const card = { x: 100, y: 50, width: 300, height: 200 }
    const button = { x: 8, y: 8, width: 80, height: 32 }
    const focus = drawn((graph, pageId) => {
      const { id } = graph.createNode('FRAME', pageId, card)
      graph.createNode('TEXT', id, { x: 16, y: 16, width: 100, height: 20 })
      const footer = graph.createNode('FRAME', id, { x: 16, y: 120, width: 268, height: 60 })
      graph.createNode('RECTANGLE', footer.id, button)
      return [id]
    })
    // The last child of the last child, placed on the page: where the drawing grows.
    const newest = { ...button, x: 100 + 16 + 8, y: 50 + 120 + 8 }
    expect(focus).toMatchObject({
      cursor: { x: newest.x + newest.width, y: newest.y + newest.height },
      outline: [card, newest]
    })
  })

  test('at the last of many layers, outlining no more than the room is sent', () => {
    const count = MAX_OUTLINE + 4
    const focus = drawn((graph, pageId) =>
      Array.from({ length: count }, (_, index) => {
        const box = { x: index * 10, y: 0, width: 8, height: 8 }
        return graph.createNode('RECTANGLE', pageId, box).id
      })
    )
    expect(focus?.cursor).toEqual({ x: (count - 1) * 10 + 8, y: 8 })
    expect(focus?.outline).toHaveLength(MAX_OUTLINE)
  })

  test('nowhere before there is a layer', () => {
    expect(drawn(() => [])).toBeNull()
  })
})

const stores: ReturnType<typeof createEditorStore>[] = []
afterEach(() => {
  for (const store of stores.splice(0)) store.preparationController.dispose()
})

describe('streamed JSX on the DOM scene', () => {
  test('draws over the page without touching the document, and goes when the call ends', async () => {
    const store = createEditorStore(new SceneGraph())
    stores.push(store)
    const pageId = store.state.currentPageId
    const focused: unknown[] = []
    const preview = createCanvasPreview(store, () => pageId, {
      activeTabOnly: false,
      onFocus: (focus) => focused.push(focus)
    })

    preview.start('call-1')
    preview.delta('call-1', '{"x":40,"y":40,"jsx":"<Frame w={200} h={100}><Rect w={50} h={50}/>')
    await expectPoll(() => scenePreviews(store).length === 1)
    const [shown] = scenePreviews(store)
    expect(shown?.pageId).toBe(pageId)
    expect(shown?.nodeIds).toHaveLength(1)
    expect(shown?.graph).not.toBe(store.graph)
    expect(focused).toHaveLength(1)

    // An update redraws under the same key, so the scene updates it in place.
    preview.delta('call-1', '<Rect w={60} h={60}/>')
    await expectPoll(() => scenePreviews(store)[0] !== shown)
    expect(scenePreviews(store)[0]?.key).toBe(shown?.key)

    expect(store.graph.getNode(pageId)?.childIds).toEqual([])
    expect(store.undo.canUndo).toBe(false)
    preview.finish('call-1')
    expect(scenePreviews(store)).toEqual([])
  })
})

async function expectPoll(condition: () => boolean, timeout = 2000): Promise<void> {
  const start = performance.now()
  while (!condition()) {
    if (performance.now() - start > timeout) throw new Error('Timed out waiting for the preview')
    await Bun.sleep(20)
  }
}
