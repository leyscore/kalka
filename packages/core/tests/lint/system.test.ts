import { describe, expect, test } from 'bun:test'

import { openSheet, paint, SKY, suggestedBy } from '#core-tests/helpers/lint'

import { safeFixes } from '@kalka/core/lint'
import type { VariableScope } from '@kalka/scene-graph'

// With sizes for something in its variables, a document has a system, which the rules then follow
// in place of their own scales.

function openSystem() {
  const sheet = openSheet()
  /** Makes variables for one use, and gives the id of the last. */
  const define = (scope: VariableScope, sizes: Record<string, number>): string => {
    const { id: collectionId } = sheet.graph.createCollection('Acme')
    let last = ''
    for (const [name, size] of Object.entries(sizes)) {
      const variable = sheet.graph.createVariable(name, 'FLOAT', collectionId, size)
      variable.scopes = [scope]
      last = variable.id
    }
    return last
  }
  return { ...sheet, define }
}

describe('a gap', () => {
  const RULE = 'consistent-spacing'

  test('of the system is bound to its variable, safely', () => {
    const { draw, check, apply, now, define } = openSystem()
    const variableId = define('GAP', { 'Gap/16': 16, 'Gap/24': 24 })
    const stack = draw('FRAME', { layoutMode: 'VERTICAL', itemSpacing: 24 })
    const messages = check(RULE)
    const path = 'itemSpacing'
    expect(messages.map(({ fix }) => fix)).toEqual([
      { kind: 'bind-variable', path, variableId, variableName: 'Gap/24' }
    ])
    apply(safeFixes(messages))
    expect(now(stack).boundVariables).toEqual({ [path]: variableId })
    expect(check(RULE)).toEqual([])
  })

  test('that the system has not can be made the closest one', () => {
    const { draw, check, apply, now, define } = openSystem()
    const variableId = define('GAP', { 'Gap/24': 24, 'Gap/16': 16 })
    // Without a system this is fine, as all even numbers are.
    const stack = draw('FRAME', { layoutMode: 'VERTICAL', paddingTop: 18 })
    const messages = check(RULE)
    expect(messages).toHaveLength(1)
    expect(messages[0].message).toContain('not in the design system')
    expect(safeFixes(messages)).toEqual([])
    const [closest] = suggestedBy(messages)
    expect(closest.fix).toMatchObject({ variableId, value: 16 })
    apply([closest])
    expect(now(stack)).toMatchObject({ paddingTop: 16, boundVariables: { paddingTop: variableId } })
  })
})

test('text can have any size until the document has sizes for it', () => {
  const { draw, check, define } = openSystem()
  draw('TEXT', { text: 'Hi', fontSize: 19 })
  expect(check('consistent-font-size')).toEqual([])
  const variableId = define('FONT_SIZE', { 'Text/base': 16, 'Text/lg': 20 })
  const [closest] = suggestedBy(check('consistent-font-size'))
  expect(closest.fix).toMatchObject({ variableId, value: 20 })
})

test('a radius that the system has not can be made the closest one', () => {
  const { draw, check, define } = openSystem()
  const variableId = define('CORNER_RADIUS', { 'Radius/md': 12 })
  draw('RECTANGLE', { width: 100, height: 100, cornerRadius: 10 })
  const [closest] = suggestedBy(check('consistent-radius'))
  expect(closest.fix).toMatchObject({ variableId, value: 12 })
})

describe('a frame like a component', () => {
  const RULE = 'no-detached-instances'

  test('can be made an instance of it, that says the same', () => {
    const { graph, pageId, draw, check, apply } = openSheet()
    const fills = [paint(SKY)]
    const component = draw('COMPONENT', { name: 'Button', fills })
    draw('TEXT', { text: 'Buy' }, component.id)
    const frame = draw('FRAME', { name: 'btn', fills, x: 200 })
    draw('TEXT', { text: 'Sell' }, frame.id)

    const suggested = suggestedBy(check(RULE))
    const fix = { kind: 'use-component', componentId: component.id, componentName: 'Button' }
    expect<unknown>(suggested).toEqual([{ nodeId: frame.id, fix }])
    expect(apply(suggested)).toBe(1)
    const [, instance, ...others] = graph.getChildren(pageId)
    expect(others).toEqual([])
    expect(instance).toMatchObject({ type: 'INSTANCE', componentId: component.id, x: 200 })
    expect(graph.getChildren(instance.id).map(({ text }) => text)).toEqual(['Sell'])
  })

  test('is not one that only has the name of one, unless asked for', () => {
    const { draw, check } = openSheet()
    const frame = draw('FRAME', { name: 'Button', layoutMode: 'HORIZONTAL' })
    draw('TEXT', { text: 'Go' }, frame.id)
    expect(check(RULE)).toHaveLength(0)
    expect(check(RULE, { byName: true })).toHaveLength(1)
  })
})
