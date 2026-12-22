import { describe, expect, test } from 'bun:test'

import type { FigmaNodeProxy } from '@kalka/core/figma-api'

import { type Look, Script, write } from '../helpers/script'

// Expected values were observed by running the same scripts in live Figma on 2026-10-06.

/** How a layer sizes itself, across then down, and what its parent does with it. */
const sizing = (layer: FigmaNodeProxy) =>
  [
    layer.layoutSizingHorizontal,
    layer.layoutSizingVertical,
    layer.layoutGrow,
    layer.layoutAlign
  ].join(' ')

/** The sizing of a frame along its own axes, main axis first. */
const axes = (frame: FigmaNodeProxy) => [frame.primaryAxisSizingMode, frame.counterAxisSizingMode]

function fixedStack(layoutMode: 'HORIZONTAL' | 'VERTICAL') {
  const figma = new Script()
  const stack = figma.draw('FRAME', {
    layoutMode,
    size: [300, 300],
    primaryAxisSizingMode: 'FIXED',
    counterAxisSizingMode: 'FIXED'
  })
  const add = (kind: 'FRAME' | 'TEXT', look: Look = {}): FigmaNodeProxy =>
    figma.draw(kind, { inside: stack, ...look })
  return { figma, stack, add }
}

describe('sizing in auto layout', () => {
  test('fill grows along the parent and stretches across it', () => {
    const { add } = fixedStack('HORIZONTAL')
    expect(sizing(add('FRAME', { layoutSizingHorizontal: 'FILL' }))).toBe('FILL FIXED 1 INHERIT')
    expect(sizing(add('FRAME', { layoutSizingVertical: 'FILL' }))).toBe('FIXED FILL 0 STRETCH')
  })

  test('layoutAlign stretches a layer by itself', () => {
    const child = fixedStack('VERTICAL').add('FRAME')
    expect(child.layoutAlign).toBe('INHERIT')
    child.layoutAlign = 'STRETCH'
    expect(child.layoutAlign).toBe('STRETCH')
  })

  test('a stack in a stack fills through its parent and hugs through its own axes', () => {
    const inner = fixedStack('VERTICAL').add('FRAME', {
      layoutMode: 'HORIZONTAL',
      layoutSizingHorizontal: 'FILL',
      layoutSizingVertical: 'HUG'
    })
    expect(sizing(inner)).toBe('FILL HUG 0 STRETCH')
    expect(axes(inner)).toEqual(['FIXED', 'AUTO'])

    inner.layoutSizingVertical = 'FILL'
    expect(sizing(inner)).toBe('FILL FILL 1 STRETCH')
    expect(inner.counterAxisSizingMode).toBe('FIXED')
    expect([inner.width, inner.height]).toEqual([300, 300])
  })

  test.each([
    ['VERTICAL', 'HORIZONTAL', 'layoutSizingVertical'],
    ['HORIZONTAL', 'VERTICAL', 'layoutSizingHorizontal']
  ] as const)('across a %s stack, a %s one fixes its counter axis', (outside, inside, field) => {
    const { figma, add } = fixedStack(outside)
    const child = add('FRAME', { layoutMode: inside, [field]: 'FIXED' })
    child.resize(200, 44)
    expect(child[field]).toBe('FIXED')
    expect(figma.stored(child).counterAxisSizing).toBe('FIXED')
  })

  test('text hugs through textAutoResize', () => {
    const text = fixedStack('HORIZONTAL').add('TEXT', {
      textAutoResize: 'WIDTH_AND_HEIGHT',
      characters: 'Hello'
    })
    const state = () => `${sizing(text)} ${Reflect.get(text, 'textAutoResize')}`
    expect(state()).toBe('HUG HUG 0 INHERIT WIDTH_AND_HEIGHT')

    const steps: [side: 'Horizontal' | 'Vertical', sizing: string, result: string][] = [
      ['Horizontal', 'FIXED', 'FIXED HUG 0 INHERIT HEIGHT'],
      ['Vertical', 'FIXED', 'FIXED FIXED 0 INHERIT NONE'],
      ['Vertical', 'HUG', 'FIXED HUG 0 INHERIT HEIGHT'],
      ['Horizontal', 'HUG', 'HUG HUG 0 INHERIT WIDTH_AND_HEIGHT'],
      ['Horizontal', 'FILL', 'FILL HUG 1 INHERIT HEIGHT'],
      ['Vertical', 'FILL', 'FILL FILL 1 STRETCH NONE'],
      // Text cannot hug its width while its height fills, so the width becomes fixed.
      ['Horizontal', 'HUG', 'FIXED FILL 0 STRETCH NONE']
    ]
    for (const [side, value, result] of steps) {
      text[`layoutSizing${side}`] = value
      expect(state()).toBe(result)
    }
  })

  test('text outside a stack is fixed', () => {
    const text = new Script().draw('TEXT', { characters: 'Hello' })
    expect(sizing(text)).toStartWith('FIXED FIXED')
  })
})

describe('sizing that Figma refuses', () => {
  const refuse = (layer: FigmaNodeProxy, side: string, value: string, reason: string) => {
    expect(() => write(layer, `layoutSizing${side}`, value)).toThrow(
      `in set_layoutSizing${side}: ${reason}`
    )
    expect(sizing(layer)).toStartWith('FIXED FIXED')
  }

  test('any but fixed outside auto layout', () => {
    const loose: FigmaNodeProxy = new Script().draw('FRAME')
    const reason = 'node must be an auto-layout frame or a child of an auto-layout frame'
    refuse(loose, 'Horizontal', 'FILL', reason)
    loose.layoutMode = 'VERTICAL'
    loose.layoutSizingVertical = 'HUG'
    expect(sizing(loose)).toStartWith('FIXED HUG')
    expect(loose.primaryAxisSizingMode).toBe('AUTO')
  })

  test('hugging on a frame without layout, and filling with an absolute position', () => {
    const { add } = fixedStack('HORIZONTAL')
    refuse(
      add('FRAME'),
      'Vertical',
      'HUG',
      'HUG can only be set on auto-layout frames or text children of auto-layout frames'
    )
    refuse(
      add('FRAME', { layoutPositioning: 'ABSOLUTE' }),
      'Horizontal',
      'FILL',
      'FILL cannot be set on absolute positioned auto-layout children'
    )
  })
})

// Repeats Figma desktop 126 scripts.
describe('the axes of a new frame', () => {
  test('hug along the main one, until a script fixes it', () => {
    const frame = new Script().draw('FRAME', { layoutMode: 'VERTICAL' })
    expect([...axes(frame), frame.layoutSizingVertical]).toEqual(['AUTO', 'FIXED', 'HUG'])
    frame.primaryAxisSizingMode = 'FIXED'
    frame.counterAxisSizingMode = 'AUTO'
    expect(axes(frame)).toEqual(['FIXED', 'AUTO'])
    expect(sizing(frame)).toStartWith('HUG FIXED')
  })

  test('hug the layers, until a resize fixes both', () => {
    const figma = new Script()
    const frame = figma.draw('FRAME')
    figma.draw('RECTANGLE', { size: [40, 20], inside: frame })
    frame.layoutMode = 'VERTICAL'
    expect([...axes(frame), frame.height]).toEqual(['AUTO', 'FIXED', 20])
    frame.resize(200, 120)
    expect([...axes(frame), frame.height]).toEqual(['FIXED', 'FIXED', 120])
  })

  test('are both fixed in a grid', () => {
    expect(axes(new Script().draw('FRAME', { layoutMode: 'GRID' }))).toEqual(['FIXED', 'FIXED'])
  })
})
