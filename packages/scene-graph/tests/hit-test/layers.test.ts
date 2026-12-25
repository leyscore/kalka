import { describe, expect, test } from 'bun:test'

import {
  at,
  box,
  component,
  frame,
  group,
  stage,
  type Sketch,
  type Stage
} from '#scene-graph-tests/helpers/stage'

import type { Fill } from '@kalka/scene-graph'

/** The name of the layer that a click finds, in the page or in the layer named. */
const click = (s: Stage, [x, y]: [number, number], inside?: string) =>
  s.graph.hitTest({ x, y }, inside && s.id(inside))?.name

/** The same for a click with Command, which goes as deep as it can. */
const deepClick = (s: Stage, [x, y]: [number, number], inside?: string) =>
  s.graph.hitTestDeep({ x, y }, { scopeId: inside && s.id(inside) })?.name

describe('a click', () => {
  test('finds the layer in front, and nothing where there is none', () => {
    const s = stage(box('behind', at(0, 0)), box('front', at(50, 50)))
    expect(click(s, [75, 75])).toBe('front')
    expect(click(s, [25, 25])).toBe('behind')
    expect(click(s, [300, 300])).toBeUndefined()
    expect(click(stage(), [0, 0])).toBeUndefined()
  })

  test('finds a layer that is locked or transparent, and not one that is hidden', () => {
    const found = (fields: Sketch['fields']) =>
      click(stage(box('box', { ...at(0, 0), ...fields })), [50, 50])
    expect(found({ locked: true })).toBe('box')
    expect(found({ opacity: 0 })).toBe('box')
    expect(found({ visible: false })).toBeUndefined()
  })

  test('goes through a frame that paints nothing, to a layer in it that is shown', () => {
    const card = (visible: boolean) =>
      stage(frame('card', at(0, 0, 200), box('label', { ...at(50, 50, 50), visible })))
    expect(click(card(true), [75, 75])).toBe('label')
    expect(click(card(false), [75, 75])).toBeUndefined()
  })
})

describe('a click on a frame of a page written as HTML', () => {
  const solid: Fill = {
    type: 'SOLID',
    color: { r: 1, g: 1, b: 1, a: 1 },
    opacity: 1,
    visible: true
  }
  const inFrontOf = (style: Record<string, string>) =>
    stage(
      frame(
        'behind',
        { ...at(0, 0, 300), fills: [solid] },
        frame('picture', { ...at(50, 50), style })
      )
    )
  const found = (style: Record<string, string>) => deepClick(inFrontOf(style), [100, 100])

  test('finds the picture or the gradient that its CSS draws', () => {
    expect(found({ 'background-image': 'url("data:image/png;base64,AA==")' })).toBe('picture')
    expect(found({ background: 'radial-gradient(red, blue)' })).toBe('picture')
  })

  test('goes through one whose CSS draws nothing, or draws only its text', () => {
    expect(found({ 'background-image': 'none' })).toBe('behind')
    expect(
      found({ 'background-image': 'linear-gradient(red, blue)', 'background-clip': 'text' })
    ).toBe('behind')
  })
})

describe('a click in groups', () => {
  const nested = () =>
    stage(
      group('outer', at(100, 100, 300), group('inner', at(50, 50, 100), box('box', at(10, 10, 30))))
    )

  test('finds one level at a time, from the group that is open', () => {
    const s = nested()
    expect(click(s, [165, 165])).toBe('outer')
    expect(click(s, [165, 165], 'outer')).toBe('inner')
    expect(click(s, [165, 165], 'inner')).toBe('box')
  })

  test('finds nothing outside of the group, nor between the layers of an open one', () => {
    const s = nested()
    expect(click(s, [50, 50])).toBeUndefined()
    expect(click(s, [350, 350], 'outer')).toBeUndefined()
  })

  test('with Command finds the deepest layer at once', () => {
    expect(deepClick(nested(), [165, 165])).toBe('box')
  })

  test('stops at a locked group', () => {
    const s = stage(group('locked', { ...at(0, 0), locked: true }, box('box', at(10, 10, 50))))
    expect(click(s, [20, 20])).toBe('locked')
  })

  test('stops at a locked frame, even with Command', () => {
    const s = stage(frame('locked', { ...at(0, 0), locked: true }, box('box', at(10, 10, 50))))
    expect(deepClick(s, [20, 20])).toBe('locked')
  })
})

test.each([
  ['component', component],
  [
    'instance',
    (...drawn: Parameters<typeof component>) => ({
      ...component(...drawn),
      type: 'INSTANCE' as const
    })
  ]
])('a click finds a whole %s; the layers in it need Command, or to be in it', (_, draw) => {
  const s = stage(draw('button', at(50, 50), box('label', at(5, 5, 20))))
  expect(click(s, [60, 60])).toBe('button')
  expect(deepClick(s, [60, 60])).toBe('label')
  expect(deepClick(s, [60, 60], 'button')).toBe('label')
})
