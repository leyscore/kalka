import { expect, test } from 'bun:test'

import { figmaSchema } from '../src/fig'
import { getSchemaBytes } from '../src/fig/codec'
import {
  decodeBinarySchema,
  expectEnumValue,
  expectFieldNumber,
  findDefinition,
  validateSchema
} from '../src/schema-runtime'

/** Numbers read off schemas that current Figma files carry; an update must not move them. */
const FIELDS = {
  Paint: { colorVar: 21 },
  TextLineData: { sourceDirectionality: 9 },
  ComponentPropDef: { varValue: 9 },
  Glyph: { emojiCodePoints: 7, rotation: 9 },
  NodeChange: {
    stackWrap: 323,
    stackCounterSpacing: 324,
    pageType: 397,
    gridChildVerticalAlign: 476,
    gridChildHorizontalAlign: 477
  }
}
const ENUMS = {
  VariableField: { TEXT_DATA: 11, STACK_COUNTER_SPACING: 23, OVERRIDDEN_SYMBOL_ID: 37 },
  EditorType: { DESIGN: 0, SLIDES: 2 }
}

test('Kalka’s copy of Figma’s schema is whole and valid', () => {
  validateSchema(figmaSchema)

  expect(figmaSchema.definitions).toHaveLength(605)
  expect(findDefinition(figmaSchema, 'InteractiveSlideElementChange')?.kind).toBe('MESSAGE')
  expect(decodeBinarySchema(getSchemaBytes()).definitions).toHaveLength(605)
})

test('fields and enum members have the numbers Figma gives them', () => {
  for (const [type, fields] of Object.entries(FIELDS))
    for (const [name, id] of Object.entries(fields)) expectFieldNumber(figmaSchema, type, name, id)
  for (const [type, members] of Object.entries(ENUMS))
    for (const [name, value] of Object.entries(members))
      expectEnumValue(figmaSchema, type, name, value)
})
