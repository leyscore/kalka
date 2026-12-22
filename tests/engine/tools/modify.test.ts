import { describe, expect, test } from 'bun:test'

import { pick } from 'es-toolkit'

import { computeAllLayouts } from '@kalka/core'

import { expectDefined } from '#tests/helpers/assert'
import { Workbench } from '#tests/helpers/workbench'

/** A document with one layer, and tools called on that layer. */
function one(type: 'FRAME' | 'RECTANGLE' | 'TEXT') {
  const bench = new Workbench()
  const id = bench.draw(type)
  return {
    bench,
    id,
    apply: <Answer>(tool: string, args: object) => bench.run<Answer>(tool, { id, ...args }),
    layer: () => bench.layer(id),
    stored: () => bench.stored(id)
  }
}

describe('appearance', () => {
  test('set_fill replaces what the layer was filled with', () => {
    const { apply, layer } = one('FRAME')
    apply('set_fill', { color: '#00ff00' })
    apply('set_fill', { color: '#ff0000' })
    expect(layer().fills).toMatchObject([{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }])
  })

  test('set_fill says when there is no such layer', () => {
    const answer = new Workbench().run('set_fill', { id: 'nonexistent', color: '#ff0000' })
    expect(answer.error).toContain('not found')
  })

  test('set_stroke draws a line of a color and weight', () => {
    const { apply, layer } = one('RECTANGLE')
    apply('set_stroke', { color: '#0000ff', weight: 2 })
    expect(layer().strokes).toMatchObject([{ color: { r: 0, g: 0, b: 1 }, weight: 2 }])
  })

  test('set_constraints pins each axis', () => {
    const { apply, layer } = one('RECTANGLE')
    apply('set_constraints', { horizontal: 'CENTER', vertical: 'STRETCH' })
    expect(layer().constraints).toEqual({ horizontal: 'CENTER', vertical: 'STRETCH' })
  })
})

describe('set_effects', () => {
  test.each([
    ['a shadow', { type: 'DROP_SHADOW', color: '#000000', offset_y: 4, radius: 8, spread: 0 }],
    ['a blur, which has no color', { type: 'BACKGROUND_BLUR', radius: 10 }]
  ])('adds %s', (_, effect) => {
    const { apply, layer } = one('FRAME')
    apply('set_effects', effect)
    expect(layer().effects).toMatchObject([{ type: effect.type, radius: effect.radius }])
  })

  test('stacks progressive blur, noise, texture and glass until told to replace them', () => {
    const { apply, layer } = one('FRAME')
    for (const effect of [
      { type: 'FOREGROUND_BLUR', radius: 12, progressive: true, start_radius: 2 },
      { type: 'NOISE', noise_type: 'DUOTONE', density: 0.3 },
      { type: 'TEXTURE', radius: 6 },
      { type: 'GLASS', radius: 8, refraction: 0.4 }
    ]) {
      apply('set_effects', effect)
    }
    const downwards = { startOffset: { x: 0.5, y: 0 }, endOffset: { x: 0.5, y: 1 } }
    expect(layer().effects).toMatchObject([
      { type: 'LAYER_BLUR', blurType: 'PROGRESSIVE', radius: 12, startRadius: 2, ...downwards },
      { type: 'NOISE', noiseType: 'DUOTONE', density: 0.3 },
      { type: 'TEXTURE', radius: 6, clipToShape: true },
      { type: 'GLASS', radius: 8, refraction: 0.4, depth: 20 }
    ])

    apply('set_effects', { type: 'INNER_SHADOW', replace: true })
    expect(layer().effects.map(({ type }) => type)).toEqual(['INNER_SHADOW'])
  })
})

describe('update_node', () => {
  test('moves, resizes and fades a layer, and says what it changed', () => {
    const { apply, layer } = one('RECTANGLE')
    const changes = { x: 50, y: 75, width: 200, height: 150, opacity: 0.5 }
    const { updated } = apply<{ updated: string[] }>('update_node', changes)

    expect(updated).toEqual(expect.arrayContaining(['x', 'size', 'opacity']))
    const { x, y, width, height, opacity } = layer()
    expect({ x, y, width, height, opacity }).toEqual(changes)
  })

  test('rounds the corners', () => {
    const { apply, layer } = one('RECTANGLE')
    apply('update_node', { corner_radius: 12 })
    expect(layer().cornerRadius).toBe(12)
  })
})

describe('set_layout', () => {
  const SIZING = ['primaryAxisSizing', 'counterAxisSizing'] as const

  test('sets the direction, gap and padding', () => {
    const { apply, stored } = one('FRAME')
    apply('set_layout', { direction: 'VERTICAL', spacing: 16, padding: 20 })
    expect(stored()).toMatchObject({
      layoutMode: 'VERTICAL',
      itemSpacing: 16,
      paddingLeft: 20,
      paddingTop: 20
    })
  })

  test('makes a frame hug its content on both axes when it turns the layout on', () => {
    const { apply, stored } = one('FRAME')
    // As in Figma, a new frame hugs along its main axis only.
    expect(stored().layoutMode).toBe('NONE')
    expect(pick(stored(), SIZING)).toEqual({ primaryAxisSizing: 'HUG', counterAxisSizing: 'FIXED' })

    apply('set_layout', { direction: 'VERTICAL' })
    expect(stored().layoutMode).toBe('VERTICAL')
    expect(pick(stored(), SIZING)).toEqual({ primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' })
  })

  test('leaves the sizing alone once the layout is on', () => {
    const { bench, id, apply, stored } = one('FRAME')
    apply('set_layout', { direction: 'HORIZONTAL' })
    bench.graph.updateNode(id, { primaryAxisSizing: 'FIXED' })
    apply('set_layout', { spacing: 24 })
    expect(pick(stored(), SIZING)).toEqual({ primaryAxisSizing: 'FIXED', counterAxisSizing: 'HUG' })
  })

  test('lets the frame grow around its children', () => {
    const { bench, id, apply, stored } = one('FRAME')
    apply('set_layout', { direction: 'VERTICAL', spacing: 8, padding: 16 })
    const children = 5
    for (let index = 0; index < children; index++) {
      bench.draw('RECTANGLE', { parent_id: id, width: 280, height: 50 })
    }
    computeAllLayouts(bench.graph)

    expect(stored().primaryAxisSizing).toBe('HUG')
    expect(stored().height).toBe(16 + children * 50 + (children - 1) * 8 + 16)
  })
})

describe('set_font_range', () => {
  function styled(text: string, style: object) {
    const { apply, stored } = one('TEXT')
    apply('set_text', { text })
    apply('set_font_range', { start: 0, ...style })
    return stored().styleRuns
  }

  test('styles part of a text', () => {
    const runs = styled('Hello World', { end: 5, family: 'Inter', size: 18, style: 'Bold' })
    for (const { start, length, style } of runs) {
      expect([typeof start, typeof length]).toEqual(['number', 'number'])
      expect(style).toBeDefined()
    }
    const bold = runs.filter(({ style }) => style.fontWeight === 700)
    expect(bold).toMatchObject([{ start: 0, length: 5 }])
  })

  test('colors part of a text', () => {
    const runs = styled('Red text', { end: 3, color: '#ff0000' })
    const colored = expectDefined(
      runs.find(({ style }) => style.fills?.length),
      'colored run'
    )
    expect(colored.style.fills?.[0].color.r).toBeCloseTo(1)
  })
})
