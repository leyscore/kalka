import { describe, expect, test } from 'bun:test'

// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toStandardJsonSchema as toStandardJSONSchema } from '@valibot/to-json-schema'
import * as v from 'valibot'

import { toolNumber } from '@kalka/core/tools'

import { getTool } from '#tests/helpers/tools'
import { Workbench } from '#tests/helpers/workbench'

type Standard = Parameters<typeof toStandardJSONSchema>[0]

const advertised = (schema: Standard) =>
  toStandardJSONSchema(schema)['~standard'].jsonSchema.input({ target: 'draft-07' })

const accepts = (tool: string, args: object) => v.safeParse(getTool(tool).input, args).success

describe('a number that a model sends', () => {
  const percent = v.object({
    value: toolNumber(v.pipe(v.number(), v.minValue(0), v.maxValue(100)))
  })

  test('can come as text, and is a number from there on', () => {
    for (const value of [42, '42', ' 42 '])
      expect(v.parse(percent, { value })).toEqual({ value: 42 })
  })

  const nonsense = ['Infinity', '-Infinity', 'NaN', '1e999', 'abc', '', ' ', '\t\n']
  test.each([Infinity, -Infinity, Number.NaN, ...nonsense, '101', '-1'])(
    'is refused when it is %p',
    async (value) => {
      expect(v.is(percent, { value })).toBe(false)
      const { issues } = await toStandardJSONSchema(percent)['~standard'].validate({ value })
      expect(issues).toBeDefined()
    }
  )

  test('is advertised as a number with its bounds, or text', () => {
    const value = { anyOf: [{ type: 'number', minimum: 0, maximum: 100 }, { type: 'string' }] }
    expect(advertised(percent)).toMatchObject({ properties: { value } })
    const font_weight = { anyOf: [{ minimum: 100, maximum: 900 }, { type: 'string' }] }
    expect(advertised(getTool('update_node').input)).toMatchObject({ properties: { font_weight } })
  })

  test('is checked in the same way when a tool runs', () => {
    const bench = new Workbench()
    const id = bench.add('RECTANGLE')
    bench.run('set_opacity', { id, value: '0.5' })
    for (const value of ['Infinity', '  ']) {
      expect(() => bench.run('set_opacity', { id, value })).toThrow()
    }
    expect(bench.stored(id).opacity).toBe(0.5)
  })
})

describe('the limits of a field', () => {
  test.each([
    { tool: 'analyze_spacing', field: 'grid', within: [0.5, 8], beyond: [0, -1] },
    { tool: 'arrange', field: 'cols', within: [1, 3], beyond: [0, -1, 1.5] },
    { tool: 'get_components', field: 'limit', within: [0, 50], beyond: [-1, 1.5] },
    { tool: 'update_node', field: 'font_weight', within: [100, 900], beyond: [99, 901] }
  ])('hold for $field of $tool, as a number and as text', ({ tool, field, within, beyond }) => {
    const others = 'id' in getTool(tool).input.entries ? { id: 'node' } : {}
    const accepted = (value: unknown) => accepts(tool, { ...others, [field]: value })
    const bothWays = (values: readonly number[]) => [...values, ...values.map(String)]

    expect(bothWays(within).filter((value) => !accepted(value))).toEqual([])
    expect(bothWays(beyond).filter(accepted)).toEqual([])
  })

  test.each([
    'group_nodes',
    ...['subtract', 'union', 'intersect', 'exclude'].map((operation) => `boolean_${operation}`)
  ])('ask for two layers or more in %s', (tool) => {
    expect(accepts(tool, { ids: ['one'] })).toBe(false)
    expect(accepts(tool, { ids: ['one', 'two'] })).toBe(true)
    expect(advertised(getTool(tool).input)).toMatchObject({ properties: { ids: { minItems: 2 } } })
  })

  test('come from the schema, as do the choices and the defaults', () => {
    const box = { x: 0, y: 0, width: 10, height: 10 }
    expect(v.parse(getTool('create_shape').input, { type: 'RECTANGLE', ...box }).type).toBe(
      'RECTANGLE'
    )
    expect(accepts('create_shape', { type: 'not-a-shape', ...box })).toBe(false)
    expect(v.parse(getTool('get_components').input, {}).source).toBe('all')
  })
})
