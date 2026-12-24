import { describe, expect, test } from 'bun:test'

import type { SceneNode } from '@kalka/scene-graph'

import { at, box, component, frame, stage, text } from '../helpers/stage'

type Fields = Partial<SceneNode>

describe('the position on the page that is remembered', () => {
  const moving: [string, Fields][] = [
    ['x', { x: 150 }],
    ['y', { y: 99 }],
    ['width', { width: 200 }],
    ['rotation', { rotation: 45 }],
    ['padding', { paddingLeft: 20 }],
    ['auto layout', { layoutMode: 'HORIZONTAL' }],
    ['x along with fills', { x: 150, fills: [] }]
  ]
  test.each(moving)('is worked out again after a change of %s', (_, changes) => {
    const s = stage(frame('Frame', at(10, 20)))
    const { graph } = s
    const id = s.id('Frame')
    const before = graph.getAbsolutePosition(id)
    graph.updateNode(id, changes)

    const after = graph.getAbsolutePosition(id)
    expect(after).not.toBe(before)
    if (!changes.rotation) expect(after).toEqual({ x: changes.x ?? 10, y: changes.y ?? 20 })
  })

  const still: Fields[] = [
    {},
    { fills: [] },
    { strokes: [] },
    { opacity: 0.5 },
    { name: 'Renamed' },
    { visible: false }
  ]
  test('is kept through a change that moves nothing', () => {
    const s = stage(box('Box', at(10, 20)))
    const id = s.id('Box')
    const before = s.graph.getAbsolutePosition(id)
    for (const changes of still) {
      s.graph.updateNode(id, changes)
      expect(s.graph.getAbsolutePosition(id)).toBe(before)
    }
  })
})

describe('what was drawn of a text', () => {
  const picture = new Uint8Array([1, 2, 3])
  const glyphs = [{ commandsBlob: new Uint8Array([4, 5, 6]), x: 0, y: 10, fontSize: 14 }]

  function changed(changes: Fields) {
    const s = stage(text('Text', { text: 'Imported' }))
    const { id } = s.layer('Text')
    s.graph.setNodeFieldsRaw(id, { textPicture: picture, derivedTextGlyphs: glyphs })
    s.graph.updateNode(id, changes)
    const { textPicture, derivedTextGlyphs } = s.layer('Text')
    return { picture: textPicture === picture, glyphs: derivedTextGlyphs === glyphs }
  }

  test('goes when its letters change', () => {
    expect(changed({ fontSize: 24 })).toEqual({ picture: false, glyphs: false })
    expect(changed({ textDirection: 'RTL' })).toEqual({ picture: false, glyphs: false })
  })

  test('keeps its glyphs when only their paint changes', () => {
    expect(changed({ fills: [] })).toEqual({ picture: false, glyphs: true })
    expect(changed({ textDecoration: 'UNDERLINE' })).toEqual({ picture: false, glyphs: true })
  })

  test('stays when the change is not about the text', () => {
    expect(changed({ opacity: 0.5 })).toEqual({ picture: true, glyphs: true })
  })

  test('can be missing', () => {
    const s = stage(text('Text'))
    s.graph.updateNode(s.id('Text'), { fontSize: 16 })
    expect(s.layer('Text')).toMatchObject({ fontSize: 16, textPicture: null })
  })
})

test('an instance given another component is listed with that one', () => {
  const s = stage(component('Old'), component('New'))
  const instance = s.instance('Old')
  s.graph.updateNode(instance.id, { componentId: s.id('New') })

  const listed = (name: string) => s.graph.instanceIndex.get(s.id(name))?.has(instance.id) ?? false
  expect(listed('Old')).toBe(false)
  expect(listed('New')).toBe(true)
})

test('a change to a missing layer is ignored', () => {
  const { graph } = stage()
  graph.updateNode('missing', { x: 100 })
  expect(graph.getNode('missing')).toBeUndefined()
})
