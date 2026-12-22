import { expect, test } from 'bun:test'

import { parseColor, parseDisplayableColor, tryParseColor } from '@kalka/scene-graph/color'

test.each(['blur(3px)', 'drop-shadow(0 0 2px red)', 'calc(1px)', 'translate(1px)', 'color('])(
  'reads %p as no color instead of throwing',
  (value) => {
    expect(tryParseColor(value)).toBeNull()
    expect(parseDisplayableColor(value)).toBeNull()
    expect(parseColor(value)).toEqual({ r: 0, g: 0, b: 0, a: 1 })
  }
)
