import { describe, expect, test } from 'bun:test'

import { box, frame, stage } from '#core-tests/helpers/stage'
import { compact } from 'es-toolkit'

import type { SceneNode } from '@kalka/scene-graph'

import {
  createGraphEventSubscription,
  rendererInvalidationForChanges
} from '#core/editor/graph-events'

const SHADOW = {
  type: 'DROP_SHADOW' as const,
  color: { r: 0, g: 0, b: 0, a: 0.5 },
  offset: { x: 4, y: 4 },
  radius: 8,
  spread: 0,
  visible: true
}

describe('what a change to a layer makes the renderer draw again', () => {
  // While it is dragged a layer is drawn elsewhere as it is; once dropped it is drawn afresh.
  const cases: [Partial<SceneNode>, dragged: string[], dropped: string[]][] = [
    [{ x: 10 }, [], ['picture']],
    [{ x: 10, y: 20, rotation: 30 }, [], ['picture']],
    [{ width: 20, height: 30 }, ['picture'], ['picture']],
    [{ x: 10, width: 20 }, ['picture'], ['picture']],
    [{ effects: [SHADOW] }, ['picture'], ['picture']],
    [{ vectorNetwork: null }, ['paths', 'picture'], ['paths', 'picture']],
    [{ fillGeometry: [] }, ['paths', 'picture'], ['paths', 'picture']],
    [{ strokeGeometry: [] }, ['paths', 'picture'], ['paths', 'picture']]
  ]
  test.each(cases)('%p', (changes, dragged, dropped) => {
    const stale = (preview: boolean) => {
      const { geometryCache, nodePicture } = rendererInvalidationForChanges(changes, { preview })
      return compact([geometryCache && 'paths', nodePicture && 'picture'])
    }
    expect([stale(true), stale(false)]).toEqual([dragged, dropped] as never)
  })
})

test('a layer that is edited, moved to another frame or deleted is drawn again', () => {
  const { editor, ids } = stage([frame('Left', {}, box('Tag')), frame('Right')])
  const [tag, right] = ids('Tag', 'Right')
  const { graph } = editor
  const redrawn = new Set<string>()
  const subscription = createGraphEventSubscription({
    getGraph: () => graph,
    getRenderers: () => [
      { invalidateVectorPath: () => undefined, invalidateNodePicture: (id) => redrawn.add(id) }
    ],
    scheduleComponentSync: () => undefined,
    requestRender: () => undefined,
    emitEditorEvent: () => undefined
  })
  subscription.subscribeToGraph()
  const redrawnBy = (act: () => void) => {
    redrawn.clear()
    act()
    return redrawn.has(tag)
  }
  expect(redrawnBy(() => graph.updateNode(tag, { effects: [SHADOW] }))).toBe(true)
  expect(redrawnBy(() => graph.reparentNode(tag, right))).toBe(true)
  expect(redrawnBy(() => graph.updateNode(right, { name: 'Other' }))).toBe(false)
  expect(redrawnBy(() => graph.deleteNode(tag))).toBe(true)

  subscription.unsubscribeFromGraph()
  redrawn.clear()
  graph.updateNode(right, { name: 'Unheard' })
  expect(redrawn.size).toBe(0)
})
