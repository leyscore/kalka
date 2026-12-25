import { describe, expect, test } from 'bun:test'

import type { MotionTrack } from '@kalka/dom-css/export'
import { SceneGraph } from '@kalka/scene-graph'

import {
  fitKeys,
  moveKey,
  removeKey,
  screenOf,
  setKey,
  timelineLayer,
  valueAt,
  videoLength
} from '@/app/timeline/tracks'

const fade: MotionTrack = {
  property: 'opacity',
  keys: [
    { time: 200, value: [0], easing: 'linear' },
    { time: 600, value: [1], easing: 'linear' }
  ]
}
const timesOf = (tracks: readonly MotionTrack[]) =>
  tracks.map(({ keys }) => keys.map(({ time }) => time))

describe('keys on a timeline', () => {
  test('a value set between two keys becomes a key there, and one set on a key changes it', () => {
    const between = setKey([fade], 'opacity', 400, [0.9])
    expect(timesOf(between)).toEqual([[200, 400, 600]])
    expect(valueAt(between, 'opacity', 400)).toEqual([0.9])

    const changed = setKey([fade], 'opacity', 600, [0.5])
    expect(timesOf(changed)).toEqual([[200, 600]])
    expect(valueAt(changed, 'opacity', 600)).toEqual([0.5])
  })

  test('a property without keys is at rest until it gets one', () => {
    expect(valueAt([fade], 'position', 300)).toEqual([0, 0])
    expect(valueAt(setKey([fade], 'position', 0, [40, 0]), 'position', 300)).toEqual([40, 0])
  })

  test('a key moved past another changes places with it, and over another takes its place', () => {
    expect(valueAt(moveKey([fade], 'opacity', 200, 800), 'opacity', 800)).toEqual([0])
    const over = moveKey([fade], 'opacity', 200, 600)
    expect(timesOf(over)).toEqual([[600]])
    expect(valueAt(over, 'opacity', 600)).toEqual([0])
  })

  test('removing a key leaves the others', () => {
    expect(timesOf(removeKey([fade], 'opacity', 200))).toEqual([[600]])
  })

  test('stretching a layer keeps the rhythm of its keys', () => {
    const three = setKey([fade], 'opacity', 300, [0.2])
    const stretched = fitKeys(three, { start: 200, end: 600 }, { start: 0, end: 800 })
    expect(timesOf(stretched)).toEqual([[0, 200, 800]])
  })
})

describe('what the timeline shows', () => {
  test('a preset has the keys it amounts to, and a video lasts longer than it', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    if (!page) throw new Error('no page')
    const screen = graph.createNode('FRAME', page.id)
    const card = graph.createNode('FRAME', screen.id, {
      style: { animation: 'kalka-zoom 900ms cubic-bezier(0.18, 0.8, 0.44, 1) 300ms both' }
    })
    const layer = timelineLayer(graph, card)
    expect(layer.span).toEqual({ start: 300, end: 1200 })
    expect(timesOf(layer.tracks)).toEqual([
      [300, 1200],
      [300, 1200]
    ])
    expect(videoLength([layer])).toBeGreaterThan(1200)
    expect(screenOf(graph, card.id)?.id).toBe(screen.id)
    expect(screenOf(graph, page.id)).toBeNull()
  })
})
