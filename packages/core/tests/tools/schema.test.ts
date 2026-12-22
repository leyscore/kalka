import { expect, test } from 'bun:test'

import { Agent } from '#core-tests/helpers/agent'
import * as v from 'valibot'

import { defineTool } from '@kalka/core/tools'

const paintWall = defineTool({
  name: 'paint_wall',
  description: 'Paints a wall',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    coats: v.pipe(v.number(), v.minValue(1)),
    finish: v.picklist(['MATTE', 'GLOSS'])
  }),
  execute: (_, input) => input
})
const paint = (input: Record<string, unknown>) => paintWall.execute(new Agent().figma, input)

test('a tool is given what it asks for', () => {
  expect(paint({ coats: 2, finish: 'GLOSS' })).toEqual({ coats: 2, finish: 'GLOSS' })
})

test('an agent is told everything that is wrong with what it gives a tool', () => {
  expect(() => paint({ coats: 0, finish: 'WET' })).toThrow(
    `Invalid arguments for paint_wall:
× Invalid value: Expected >=1 but received 0
  → at coats
× Invalid type: Expected ("MATTE" | "GLOSS") but received "WET"
  → at finish`
  )
})

test('an agent is told when a tool does not know what it gives', () => {
  expect(() => paint({ coats: 2, finish: 'GLOSS', color: 'red' })).toThrow(
    'Invalid arguments for paint_wall'
  )
})

// These were taken for calls that ask for nothing: the agent believed the change was made.
test.each([
  ['update_node', 'RECTANGLE', { properties: { x: 0, y: 500 } }],
  ['set_font', 'TEXT', { font: { family: 'Verdana' } }]
] as const)('%s refuses changes that are a level too deep', (tool, type, nested) => {
  const agent = new Agent()
  const { id } = agent.graph.createNode(type, agent.pageId)
  const before = structuredClone(agent.layer(id))
  expect(() => agent.run(tool, { id, ...nested })).toThrow(`Invalid arguments for ${tool}`)
  expect(agent.layer(id)).toEqual(before)
})
