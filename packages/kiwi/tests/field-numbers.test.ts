import { expect, test } from 'bun:test'

import { deflateSync } from 'fflate'

import { figmaSchema } from '../src/fig'
import { buildFigKiwi } from '../src/fig/container'
import { parseFigKiwiContainer } from '../src/fig/parse'
import { validateSchema } from '../src/schema-runtime'

test('the schema shipped with Kalka is Figma’s, whole', () => {
  validateSchema(figmaSchema)

  expect(figmaSchema.definitions).toHaveLength(605)
  expect(figmaSchema.definitions.map(({ name }) => name)).toEqual(
    expect.arrayContaining(['NodeChange', 'InteractiveSlideElementChange'])
  )
})

// Read from what Figma puts on the clipboard. A wrong number writes a value into another field.
test.each([
  ['Paint', { colorVar: 21 }],
  ['ComponentPropDef', { varValue: 9 }],
  ['TextLineData', { sourceDirectionality: 9 }],
  ['Glyph', { emojiCodePoints: 7, rotation: 9 }],
  [
    'NodeChange',
    {
      stackWrap: 323,
      stackCounterSpacing: 324,
      pageType: 397,
      gridChildVerticalAlign: 476,
      gridChildHorizontalAlign: 477
    }
  ],
  ['VariableField', { TEXT_DATA: 11, STACK_COUNTER_SPACING: 23, OVERRIDDEN_SYMBOL_ID: 37 }],
  ['EditorType', { DESIGN: 0, SLIDES: 2 }]
])('%s numbers its fields as Figma does', (type, numbers) => {
  const fields = figmaSchema.definitions.find(({ name }) => name === type)?.fields ?? []

  expect(Object.fromEntries(fields.map(({ name, value }) => [name, value]))).toMatchObject(numbers)
})

test('a file whose layers do not decompress is an error, never taken as it is', () => {
  const file = buildFigKiwi(deflateSync(Uint8Array.of(0)), Uint8Array.of(1, 2, 3))
  const damaged = file.fill(0x25, file.length - 8)

  expect(() => parseFigKiwiContainer(damaged)).toThrow()
})

test('a file cut before its layers holds no document', () => {
  const schema = Uint8Array.of(0x78, 1)
  const file = buildFigKiwi(schema, Uint8Array.of(1, 2, 3))
  // The name, the version, then each part after its length.
  const layers = 8 + 4 + 4 + schema.length

  expect(parseFigKiwiContainer(file.slice(0, layers))).toBeNull()
})
