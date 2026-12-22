import * as v from 'valibot'

import type { FigmaAPI } from '#core/figma-api'
import { oneOf, text } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'
import { VARIABLE_TYPES } from '#core/tools/variables/values'

type VariableTypeName = (typeof VARIABLE_TYPES)[number]

function listed(figma: FigmaAPI, type: VariableTypeName | undefined, named = '') {
  const wanted = named.toLowerCase()
  const variables = figma
    .getLocalVariables(type)
    .filter(({ name }) => name.toLowerCase().includes(wanted))
  return { count: variables.length, variables }
}

export const listVariables = defineTool({
  name: 'list_variables',
  description: 'List all design variables (colors, numbers, strings, booleans).',
  execution: RUN.read,
  input: v.strictObject({ type: v.optional(oneOf(VARIABLE_TYPES, 'Filter by variable type')) }),
  execute: (figma, { type }) => listed(figma, type)
})

export const getVariable = defineTool({
  name: 'get_variable',
  description: 'Get a variable by ID.',
  execution: RUN.read,
  input: v.strictObject({ id: text('Variable ID') }),
  execute: (figma, { id }) => figma.getVariableById(id) ?? notFound(id, 'Variable')
})

export const findVariables = defineTool({
  name: 'find_variables',
  description: 'Find variables by name pattern.',
  execution: RUN.read,
  input: v.strictObject({
    query: text('Name substring (case-insensitive)'),
    type: v.optional(oneOf(VARIABLE_TYPES, 'Filter by type'))
  }),
  execute: (figma, { query, type }) => listed(figma, type, query)
})
