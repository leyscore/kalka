import { expect, test } from 'bun:test'

import { parseJSXAttributes } from '#design-jsx/index'

test('a line of attributes comes apart where one ends, whatever its value holds', () => {
  const written = {
    h: 'h={48}',
    label: 'label="x=1 y"',
    visible: 'visible',
    effects: 'effects={[{ type: "blur", at: [3, { x: 1 }] }]}'
  }
  const parsed = parseJSXAttributes(Object.values(written).join(' '))
  expect(parsed).toEqual(Object.entries(written).map(([name, source]) => ({ name, source })))
})

test('what is not a list of attributes is refused', () => {
  for (const source of ['h={48', '{...rest}', 'h=48', 'w=200'])
    expect(() => parseJSXAttributes(source), source).toThrow('Invalid JSX attributes')
})
