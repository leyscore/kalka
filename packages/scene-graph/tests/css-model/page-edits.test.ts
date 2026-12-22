import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { laidOutByPage, pageStyleEdits } from '@kalka/scene-graph/css-model'

const graph = new SceneGraph()
const [page] = graph.getPages()
const frame = graph.createNode('FRAME', page.id, { width: 600, height: 200 })
const card = graph.createNode('FRAME', frame.id, { x: 212, y: 0, width: 100, height: 60 })
const moved = (changes: Partial<SceneNode>) => ({ ...card, ...changes })

describe('edits of a layer drawn by its element', () => {
  test('one its page lays out moves from its place there', () => {
    expect(pageStyleEdits(card, moved({ x: 222, y: 5 }), frame, 'color: red')).toEqual({
      position: 'relative',
      left: '10px',
      top: '5px'
    })
  })

  test('one moved before goes on from there', () => {
    const inline = 'position: relative; margin-left: 40px; left: 10px'
    expect(pageStyleEdits(card, moved({ x: 209.5 }), frame, inline)).toEqual({
      position: 'relative',
      left: '7.5px'
    })
  })

  test('one its code places goes to its coordinates', () => {
    const to = moved({ x: 222 })
    expect(pageStyleEdits(card, to, frame, 'position: absolute')).toEqual({ left: '222px' })
    const pinned = { ...card, layoutPositioning: 'ABSOLUTE' as const }
    expect(pageStyleEdits(pinned, { ...pinned, x: 222 }, frame, '')).toEqual({ left: '222px' })
  })

  test('other edits say nothing of its place', () => {
    expect(pageStyleEdits(card, moved({ opacity: 0.5 }), frame, '')).toEqual({ opacity: '0.5' })
  })

  test('a side its code gives in pixels keeps its size when the other one is dragged', () => {
    const taller = moved({ height: 90 })
    const sized = { height: '90px', 'box-sizing': 'border-box' }
    const inline = 'width: 60px; padding: 0 20px'
    expect(pageStyleEdits(card, taller, frame, inline)).toEqual({ ...sized, width: '100px' })
    expect(pageStyleEdits(card, taller, frame, 'max-width: 60px; width: 50%')).toEqual(sized)
    const wider = { width: '130px', 'box-sizing': 'border-box' }
    expect(pageStyleEdits(card, moved({ width: 130 }), frame, 'height: 20px')).toEqual({
      ...wider,
      height: '60px'
    })
    expect(pageStyleEdits(card, moved({ width: 130 }), frame, '')).toEqual(wider)
  })

  test('an artboard keeps its width whatever rule gives it', () => {
    const artboard = { ...frame, written: { html: '<main></main>' } }
    const edits = pageStyleEdits(artboard, { ...artboard, height: 300 }, page, '')
    expect(edits).toEqual({ height: '300px', width: '600px', 'box-sizing': 'border-box' })
  })

  test('only a frame without auto layout leaves a layer to the page', () => {
    const stack = graph.createNode('FRAME', page.id, { layoutMode: 'VERTICAL' })
    expect(laidOutByPage(card, frame, '')).toBe(true)
    expect(laidOutByPage(card, stack, '')).toBe(false)
    expect(laidOutByPage(card, page, '')).toBe(false)
  })
})
