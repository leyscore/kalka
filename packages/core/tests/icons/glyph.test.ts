import { describe, expect, test } from 'bun:test'

import { PlacedIcon } from '#core-tests/helpers/icon'

import { readIcon, readIconTint, withIcon } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import { detachIcon } from '#core/icons/render'

const BOX = '<path fill="none" stroke="currentColor" stroke-width="2" d="M4 4h16v16H4z"/>'
const TWO_COLORS =
  '<path fill="#e11d48" d="M2 2h20v20H2z"/><path fill="currentColor" d="M8 8h8v8H8z"/>'
/** A shield whose curves, at 16 px, end between what the floats of a file can hold. */
const SHIELD =
  '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2"><path d="M12 2.7a11.3 11.3 0 0 0 7.9 2.9a1 1 0 0 1 .8 1.1c.7 6.1-1.9 11.3-8.3 14a1.1 1.1 0 0 1-.8 0c-6.4-2.7-9-7.9-8.3-14a1 1 0 0 1 .8-1.1A11.3 11.3 0 0 0 12 2.7z"/><path d="m8.6 12.3 2.3 2.2 4.4-4.6"/></g>'

const addSquare = ({ graph, frame }: PlacedIcon) =>
  graph.createNode('RECTANGLE', frame.id, { width: 4, height: 4 })

describe('an icon counts as drawn by its set', () => {
  test('when it was just placed, with a mark of what was drawn', () => {
    const icon = PlacedIcon.of(BOX)
    expect(readIcon(icon.frame)?.glyph).toMatch(/^[0-9a-f]{8}$/)
    expect(icon.edited).toBeFalse()
  })

  test.each([
    ['a stroked one', BOX, 24],
    ['one with a color of its own', TWO_COLORS, 24],
    ['one with curves, scaled down', SHIELD, 16]
  ])('after the document is saved and opened again: %s', async (_, body, size) => {
    const icon = PlacedIcon.of(body, { size })
    const reopened = await icon.reopened()

    // Without its mark an icon would count as drawn by its set whatever became of it.
    const { glyph } = readIcon(icon.frame) ?? {}
    expect(glyph).toBeString()
    expect(readIcon(reopened.frame)?.glyph).toBe(glyph)
    expect(reopened.edited).toBeFalse()
  })

  test('when it takes another color or size, even out of proportion', () => {
    const icon = PlacedIcon.of(BOX)
    icon.recolor(parseColor('#4f46e5'))
    expect(icon.edited).toBeFalse()
    icon.resize(37, 37)
    expect(icon.edited).toBeFalse()
    icon.resize(40, 20)
    expect(icon.edited).toBeFalse()
  })

  test('when it was placed before Kalka kept that mark', () => {
    const icon = PlacedIcon.of(BOX)
    const name = readIcon(icon.frame)?.name ?? ''
    icon.graph.updateNode(icon.frame.id, { pluginData: withIcon(icon.frame, { name }) })
    addSquare(icon)

    expect(readIcon(icon.frame)).toEqual({ name: 'test:icon' })
    expect(icon.edited).toBeFalse()
  })
})

describe('an icon counts as edited', () => {
  test('once a point of a path moves', () => {
    const icon = PlacedIcon.of(BOX)
    const [{ id, vectorNetwork }] = icon.paths
    if (!vectorNetwork) throw new Error('The path has no points')
    const [first, ...others] = vectorNetwork.vertices
    const vertices = [{ ...first, x: first.x + 3 }, ...others]
    icon.graph.updateNode(id, { vectorNetwork: { ...vectorNetwork, vertices } })

    expect(icon.edited).toBeTrue()
  })

  test('once something is drawn in it, until another icon takes its place', () => {
    const icon = PlacedIcon.of(BOX)
    addSquare(icon)
    expect(icon.edited).toBeTrue()

    icon.swap(BOX, 'other')
    expect(icon.edited).toBeFalse()
  })

  test('once a color that is not the one of the icon changes', () => {
    const icon = PlacedIcon.of(TWO_COLORS)
    const red = icon.paths.find((path) => readIconTint(path).length === 0)
    if (!red) throw new Error('Every path takes the color of the icon')
    const [fill] = red.fills
    icon.graph.updateNode(red.id, { fills: [{ ...fill, color: parseColor('#16a34a') }] })

    expect(icon.edited).toBeTrue()
  })

  test.each([{ rotation: 15 }, { opacity: 0.5 }])('once a path has %p', (change) => {
    const icon = PlacedIcon.of(BOX)
    icon.graph.updateNode(icon.paths[0].id, change)
    expect(icon.edited).toBeTrue()
  })
})

test('the paths of an icon grow with it', () => {
  const icon = PlacedIcon.of(BOX)
  icon.resize(48, 48)
  expect(icon.paths.map(({ width, height }) => [width, height])).toEqual([[48, 48]])
})

test('an icon that replaces a stretched one is stretched the same', () => {
  const icon = PlacedIcon.of(BOX)
  icon.resize(40, 20)
  icon.swap(BOX, 'other', 20)

  expect(icon.paths.map(({ width, height }) => [width, height])).toEqual([[40, 20]])
  expect(icon.edited).toBeFalse()
})

test('a detached icon is nothing but its paths, still drawn the same', () => {
  const icon = PlacedIcon.of(BOX)
  const drawing = structuredClone(icon.paths.map(({ vectorNetwork }) => vectorNetwork))
  expect(icon.paths.flatMap(readIconTint)).toEqual(['stroke'])

  detachIcon(icon.graph, icon.frame.id)
  expect(readIcon(icon.frame)).toBeNull()
  expect(icon.paths.flatMap(readIconTint)).toEqual([])
  expect(icon.paths.map(({ vectorNetwork }) => vectorNetwork)).toEqual(drawing)
})
