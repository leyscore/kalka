import { describe, expect, test } from 'bun:test'

import type { FigmaNodeProxy } from '@kalka/core/figma-api'

import { type Kind, paint, Script, write } from './helpers/script'

type Field = Extract<keyof FigmaNodeProxy, string>

/** What each field reads on a new layer, and another value that a script sets. */
const FIELDS: [kind: Kind, field: Field, initial: unknown, written: unknown][] = [
  ['FRAME', 'name', 'Frame', 'Card'],
  ['FRAME', 'x', 0, 50],
  ['FRAME', 'y', 0, 100],
  ['FRAME', 'rotation', 0, 45],
  ['FRAME', 'opacity', 1, 0.5],
  ['FRAME', 'visible', true, false],
  ['FRAME', 'locked', false, true],
  ['FRAME', 'clipsContent', true, false],
  ['COMPONENT', 'clipsContent', false, true],
  ['FRAME', 'expanded', true, false],
  ['RECTANGLE', 'isMask', false, true],
  ['RECTANGLE', 'maskType', 'ALPHA', 'LUMINANCE'],
  ['FRAME', 'minWidth', null, 50],
  ['FRAME', 'maxWidth', null, 400],
  ['FRAME', 'minHeight', null, 30],
  ['FRAME', 'maxHeight', null, 600],
  ['FRAME', 'layoutMode', 'NONE', 'VERTICAL'],
  ['FRAME', 'layoutDirection', 'AUTO', 'RTL'],
  ['FRAME', 'layoutWrap', 'NO_WRAP', 'WRAP'],
  ['FRAME', 'itemSpacing', 0, 12],
  ['FRAME', 'paddingTop', 0, 16],
  ['FRAME', 'paddingRight', 0, 24],
  ['FRAME', 'paddingBottom', 0, 18],
  ['FRAME', 'paddingLeft', 0, 26],
  ['FRAME', 'primaryAxisAlignItems', 'MIN', 'SPACE_BETWEEN'],
  ['FRAME', 'counterAxisAlignItems', 'MIN', 'CENTER'],
  ['FRAME', 'counterAxisAlignContent', 'AUTO', 'SPACE_BETWEEN'],
  ['FRAME', 'itemReverseZIndex', false, true],
  ['FRAME', 'strokesIncludedInLayout', false, true],
  ['FRAME', 'strokeTopWeight', 0, 1],
  ['FRAME', 'strokeRightWeight', 0, 2],
  ['FRAME', 'strokeBottomWeight', 0, 3],
  ['FRAME', 'strokeLeftWeight', 0, 4],
  ['RECTANGLE', 'strokeMiterLimit', 4, 8],
  ['LINE', 'strokeCap', 'NONE', 'ROUND'],
  ['LINE', 'strokeJoin', 'MITER', 'BEVEL'],
  ['TEXT', 'characters', '', 'Hello World'],
  ['TEXT', 'fontSize', 12, 24],
  ['TEXT', 'textAlignHorizontal', 'LEFT', 'CENTER'],
  ['TEXT', 'textDirection', 'AUTO', 'RTL'],
  ['TEXT', 'textAutoResize', 'WIDTH_AND_HEIGHT', 'HEIGHT'],
  ['TEXT', 'textTruncation', 'DISABLED', 'ENDING']
]

describe('layer fields', () => {
  test.each(FIELDS)('%s %s starts at %p and can be %p', (kind, field, initial, written) => {
    const layer = new Script().draw(kind)
    const read = (): unknown => Reflect.get(layer, field)
    expect(read()).toEqual(initial)
    write(layer, field, written)
    expect(read()).toEqual(written)
  })

  test('a size limit can be taken off', () => {
    const frame = new Script().draw('FRAME', { minWidth: 50 })
    expect(frame.minWidth).toBe(50)
    frame.minWidth = null
    expect(frame.minWidth).toBeNull()
  })

  test('resize sets both sides', () => {
    const { width, height } = new Script().draw('FRAME', { size: [300, 200] })
    expect([width, height]).toEqual([300, 200])
  })

  test('an old layer without a stored direction reads AUTO', () => {
    const figma = new Script()
    const frame = figma.draw('FRAME', { layoutDirection: 'RTL' })
    Reflect.deleteProperty(figma.stored(frame), 'layoutDirection')
    expect(frame.layoutDirection).toBe('AUTO')
  })

  test('the graph and other internals stay out of reach', () => {
    const frame = new Script().draw('FRAME')
    expect(['_id', '_graph', '_api'].filter((name) => name in frame)).toEqual([])
  })
})

describe('corners', () => {
  test('one radius rounds every corner', () => {
    const rect = new Script().draw('RECTANGLE', { cornerRadius: 8 })
    expect([rect.cornerRadius, rect.topLeftRadius, rect.bottomRightRadius]).toEqual([8, 8, 8])
  })

  test('corners that differ read as mixed, which is a symbol', () => {
    const figma = new Script()
    const rect = figma.draw('RECTANGLE', { topLeftRadius: 4, bottomRightRadius: 12 })
    expect(typeof figma.mixed).toBe('symbol')
    expect(Object.is(rect.cornerRadius, figma.mixed)).toBe(true)
  })
})

describe('paints', () => {
  test('take the opacity and visibility a script leaves out', () => {
    const rect = new Script().draw('RECTANGLE', {
      fills: [paint(1, 0, 0)],
      strokes: [{ ...paint(0, 0, 1), opacity: 0.5 }]
    })
    expect(rect.fills).toHaveLength(1)
    expect(rect.fills[0]).toMatchObject({ color: { r: 1 }, opacity: 1, visible: true })
    expect(rect.strokes[0]).toMatchObject({ opacity: 0.5, visible: true })
  })

  test('are read as a frozen copy, so only an assignment changes the layer', () => {
    const rect = new Script().draw('RECTANGLE', { fills: [paint(1, 0, 0)] })
    const { fills } = rect
    expect(Object.isFrozen(fills)).toBe(true)
    expect(() => Reflect.apply(Array.prototype.push, fills, [{}])).toThrow()
    Reflect.set(fills[0].color, 'r', 0)
    expect(rect.fills[0].color.r).toBe(1)
  })
})

describe('text', () => {
  test.each([
    ['Roboto', 'Bold'],
    ['Inter', 'Bold Italic']
  ])('%s %s sets the family, the weight and the style', (family, style) => {
    const text = new Script().draw('TEXT', { fontName: { family, style } })
    expect(text.fontName).toEqual({ family, style })
    expect(text.fontWeight).toBe(700)
  })

  test('characters can be inserted and deleted', () => {
    const text = new Script().draw('TEXT', { characters: 'Hello World' })
    text.insertCharacters(5, ' Beautiful')
    expect(text.characters).toBe('Hello Beautiful World')
    text.deleteCharacters(5, 15)
    expect(text.characters).toBe('Hello World')
  })
})
