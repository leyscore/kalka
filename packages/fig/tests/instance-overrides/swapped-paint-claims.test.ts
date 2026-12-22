import { describe, expect, test } from 'bun:test'

import { expectPathError } from '#fig-tests/helpers/errors'
import { guid } from '#fig-tests/helpers/guid'
import {
  assign,
  define,
  inside,
  shownBy,
  tiedTo,
  type Property
} from '#fig-tests/helpers/occurrences'
import {
  BLUE,
  idOf,
  instanceOf,
  layer,
  override,
  RED,
  solidPaint
} from '#fig-tests/helpers/records'
import type { Layer } from '#fig-tests/helpers/records'

// A button clears the colour of its icon, and saves the size it has there. A property of the button
// can show another icon, which that colour and that size are not for.
const redShape = layer('VECTOR', { name: 'Red', fillPaints: [solidPaint(RED)] })
const blueShape = layer('VECTOR', { name: 'Blue', fillPaints: [solidPaint(BLUE)] })
const red = layer('SYMBOL', {}, [redShape])
const blue = layer('SYMBOL', {}, [blueShape])
const nowhere = layer('VECTOR', { name: 'Nowhere' })

interface Drawing {
  /** The layer whose colour the button clears. */
  cleared?: Layer
  /** The layer whose size the button saves. */
  measured?: Layer
  /** The layer whose size the instance with another icon saves. */
  measuredOutside?: Layer
  icon?: Layer
}

function draw({
  cleared = redShape,
  measured = redShape,
  measuredOutside = redShape,
  icon = red
}: Drawing = {}) {
  const swap: Property = {
    id: guid(90, 3),
    type: 'INSTANCE_SWAP',
    initialValue: { guidValue: icon.record.guid }
  }
  const sized = (path: Layer[], side: number) => ({
    derivedSymbolData: [override(path, { size: { x: side, y: side } })]
  })
  const shape = instanceOf(icon, { ...tiedTo(swap), ...sized([measured], 16) }, [
    override([cleared], { fillPaints: [] })
  ])
  const button = layer('SYMBOL', define(swap), [shape])
  const plain = instanceOf(button)
  const swapped = instanceOf(button, {
    ...assign([swap, { guidValue: blue.record.guid }]),
    ...sized([shape, measuredOutside], 24)
  })
  const read = (instance: Layer, derivedBounds: boolean) =>
    inside(shownBy(instance, [icon, blue, button, plain, swapped], { derivedBounds }), shape)
  return { plain, swapped, read }
}

describe('the colour and the size saved for the icon of a button', () => {
  test('are those of this icon', () => {
    const { plain, read } = draw()
    expect(inside(read(plain, false), redShape).properties.fillPaints).toEqual([])
    expect(inside(read(plain, true), redShape).derivedSize).toEqual({ x: 16, y: 16 })
  })

  test('are not those of an icon swapped in', () => {
    const { swapped, read } = draw()
    const shown = read(swapped, true)
    expect(shown.mainComponentId).toBe(idOf(blue))
    const shape = inside(shown, blueShape)
    expect(shape.properties.fillPaints).toMatchObject([{ color: BLUE }])
    expect(shape.derivedSize).toBeUndefined()
  })

  // Only what was for the icon before is left out in silence.
  test.each<[string, Drawing, boolean]>([
    ['a colour', { cleared: nowhere }, false],
    ['a size', { measured: nowhere }, true],
    ['a size saved further out', { measuredOutside: nowhere }, true]
  ])(
    'are an error in the instance with another icon if %s was for neither',
    (_what, drawing, derived) => {
      const { swapped, read } = draw(drawing)
      expectPathError(() => read(swapped, derived), 'missing-target')
    }
  )

  test('are an error too if they were for one of two layers', () => {
    const twin = layer('VECTOR', { overrideKey: redShape.record.guid })
    const { swapped, read } = draw({ icon: layer('SYMBOL', {}, [redShape, twin]) })
    expect(() => read(swapped, true)).toThrow('found 0')
  })
})
