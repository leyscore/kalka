import * as v from 'valibot'

import type { VariableType, VariableValue } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import { oneOf, text } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

/** Models write every value as text; its variable's type says how to read it. */
const READ_VALUE: Record<VariableType, (written: string) => VariableValue> = {
  COLOR: parseColor,
  FLOAT: Number,
  STRING: (written) => written,
  BOOLEAN: (written) => written === 'true'
}

/** The types a tool names. */
export const VARIABLE_TYPES = [
  'COLOR',
  'FLOAT',
  'STRING',
  'BOOLEAN'
] as const satisfies VariableType[]

export const createVariable = defineTool({
  name: 'create_variable',
  description: 'Create a new variable in a collection.',
  execution: RUN.edit,
  input: v.strictObject({
    name: text('Variable name'),
    type: oneOf(VARIABLE_TYPES, 'Variable type'),
    collection_id: text('Collection ID'),
    value: v.optional(text('Initial value (hex for COLOR, number for FLOAT, etc.)'))
  }),
  execute(figma, { name, type, collection_id: collection, value: written }) {
    const value = written === undefined ? undefined : READ_VALUE[type](written)
    return figma.createVariable(name, type, collection, value)
  }
})

export const setVariable = defineTool({
  name: 'set_variable',
  description: 'Set the value of a variable for a specific mode.',
  execution: RUN.properties,
  input: v.strictObject({
    id: text('Variable ID'),
    mode: text('Mode ID'),
    value: text('Value (hex for COLOR, number for FLOAT, etc.)')
  }),
  execute(figma, { id, mode, value: written }) {
    const target = figma.getVariableById(id)
    if (!target) return notFound(id, 'Variable')
    const value = READ_VALUE[target.type](written)
    figma.setVariableValue(id, mode, value)
    return { id, mode, value }
  }
})

export const deleteVariable = defineTool({
  name: 'delete_variable',
  description: 'Delete a variable.',
  execution: RUN.edit,
  input: v.strictObject({ id: text('Variable ID') }),
  execute(figma, { id }) {
    figma.deleteVariable(id)
    return { deleted: id }
  }
})
