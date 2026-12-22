/** @jsxImportSource @kalka/design-jsx */
import { expect, test } from 'bun:test'

import { REKA_ELEMENTS } from '#design-jsx/behaviours'
import * as exported from '#design-jsx/index'
import { Component, Switch, Text } from '#design-jsx/index'
import { node } from '#design-jsx/tree'

test('the parts of a Reka UI component are elements, called by their full name', () => {
  const thumb = node('Switch.Thumb', { w: 16 })
  const written = (
    <Switch.Root modelValue="Power">
      <Component name="Power=Off">
        <Switch.Thumb w={16} />
      </Component>
    </Switch.Root>
  )
  const off = Component({ name: 'Power=Off', children: [thumb] })
  expect(written).toEqual(node('Switch.Root', { modelValue: 'Power', children: [off] }))
  // They can be called with what goes in them after their attributes.
  const label = Text({ children: 'Off' })
  expect(Switch.Root({}, label)).toEqual(node('Switch.Root', { children: [label] }))
})

test.each(Object.entries(REKA_ELEMENTS))('all the parts of %s can be used', (name, parts) => {
  const component = new Map<string, object>(Object.entries(exported)).get(name)
  expect(Object.keys(component ?? {})).toEqual(Object.keys(parts))
})
