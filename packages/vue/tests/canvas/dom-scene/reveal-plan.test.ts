import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  MAX_REVEAL_DELAY_MS,
  MAX_REVEALED_LAYERS,
  MAX_TYPE_MS,
  MAX_TYPED_TEXTS,
  planReveal,
  revealEnd
} from '#vue/canvas/dom-scene/reveal/plan'

function card() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', pageId, { name: 'Card', width: 300, height: 200 })
  const title = graph.createNode('TEXT', frame.id, { name: 'Title', text: 'Pro plan' })
  const button = graph.createNode('RECTANGLE', frame.id, { name: 'Button' })
  return { graph, pageId, frame, title, button }
}

const motion = { reducedMotion: false }

describe('replaying an agent edit', () => {
  test('created layers appear in document order and created text types itself out', () => {
    const { graph, frame, title, button } = card()
    // Listed in any order, as edits report them.
    const steps = planReveal(
      graph,
      { created: [button.id, frame.id, title.id], written: [] },
      motion
    )
    expect(steps.map((step) => [step.id, step.kind])).toEqual([
      [frame.id, 'appear'],
      [title.id, 'type'],
      [button.id, 'appear']
    ])
    const delays = steps.map((step) => step.delay)
    expect(delays[0]).toBe(0)
    expect(delays).toEqual([...delays].sort((a, b) => a - b))
    expect(new Set(delays).size).toBe(delays.length)
  })

  test('rewritten text on an existing layer types, other existing layers do not move', () => {
    const { graph, frame, title } = card()
    const steps = planReveal(graph, { created: [], written: [title.id, frame.id] }, motion)
    expect(steps.map((step) => [step.id, step.kind])).toEqual([[title.id, 'type']])
  })

  test('longer text types for longer, within bounds', () => {
    const { graph, pageId } = card()
    const short = graph.createNode('TEXT', pageId, { text: 'Hi' })
    const long = graph.createNode('TEXT', pageId, { text: 'x'.repeat(5000) })
    const [first, second] = planReveal(graph, { created: [short.id, long.id], written: [] }, motion)
    expect(first?.duration).toBeLessThan(second?.duration ?? 0)
    expect(second?.duration).toBe(MAX_TYPE_MS)
  })

  test('a large edit animates a bounded number of layers and finishes starting them in time', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const ids = Array.from(
      { length: MAX_REVEALED_LAYERS * 20 },
      (_, index) => graph.createNode('TEXT', pageId, { text: `Row ${index}` }).id
    )
    const steps = planReveal(graph, { created: ids, written: [] }, motion)
    expect(steps).toHaveLength(MAX_REVEALED_LAYERS)
    expect(steps.filter((step) => step.kind === 'type')).toHaveLength(MAX_TYPED_TEXTS)
    expect(Math.max(...steps.map((step) => step.delay))).toBeLessThanOrEqual(MAX_REVEAL_DELAY_MS)
  })

  test('hidden, deleted and page layers are skipped', () => {
    const { graph, pageId, frame } = card()
    graph.updateNode(frame.id, { visible: false })
    const steps = planReveal(graph, { created: [frame.id, pageId, 'gone'], written: [] }, motion)
    expect(steps).toEqual([])
  })

  test('with reduced motion nothing animates', () => {
    const { graph, frame, title } = card()
    const edit = { created: [frame.id, title.id], written: [title.id] }
    expect(planReveal(graph, edit, { reducedMotion: true })).toEqual([])
  })

  test('an edit ends when its last layer has finished appearing', () => {
    const { graph, frame, title, button } = card()
    const steps = planReveal(
      graph,
      { created: [frame.id, title.id, button.id], written: [] },
      motion
    )
    const end = revealEnd(steps)
    for (const step of steps) expect(step.delay + step.duration).toBeLessThanOrEqual(end)
    expect(end).toBeGreaterThan(steps.at(-1)?.delay ?? Infinity)
    expect(revealEnd([])).toBe(0)
  })

  test('without typing, new text appears like any layer and rewritten text is left as is', () => {
    const { graph, frame, title } = card()
    const steps = planReveal(
      graph,
      { created: [frame.id, title.id], written: [title.id] },
      { ...motion, typing: false }
    )
    expect(steps.map((step) => step.kind)).toEqual(['appear', 'appear'])
    const rewritten = planReveal(
      graph,
      { created: [], written: [title.id] },
      { ...motion, typing: false }
    )
    expect(rewritten).toEqual([])
  })

  test('block by block, text and shapes inside a new block appear with it', () => {
    const { graph, frame, title, button } = card()
    const row = graph.createNode('FRAME', frame.id, { name: 'Row' })
    const label = graph.createNode('TEXT', row.id, { name: 'Label', text: 'Go' })
    const ids = [frame.id, title.id, button.id, row.id, label.id]
    const steps = planReveal(
      graph,
      { created: ids, written: [] },
      { ...motion, typing: false, blocks: true }
    )
    expect(steps.map((step) => step.id)).toEqual([frame.id, row.id])
    // A layer added to a block that was already there still appears on its own.
    const added = planReveal(
      graph,
      { created: [label.id], written: [] },
      { ...motion, typing: false, blocks: true }
    )
    expect(added.map((step) => step.id)).toEqual([label.id])
  })
})
