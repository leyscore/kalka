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

const WRITTEN_VALUE = 'Written as text: #1a2b3c for COLOR, 16 for FLOAT, true or false for BOOLEAN'

export const createVariable = defineTool({
  name: 'create_variable',
  description: 'Add a variable to a collection.',
  execution: RUN.edit,
  input: v.strictObject({
    collection_id: text('ID of the collection it goes in'),
    name: text('Name for the variable; slashes make groups, as in color/text/muted'),
    type: oneOf(VARIABLE_TYPES, 'What it holds'),
    value: v.optional(text(`Value it starts with. ${WRITTEN_VALUE}`))
  }),
  execute(figma, { name, type, collection_id: collection, value: written }) {
    const value = written === undefined ? undefined : READ_VALUE[type](written)
    return figma.createVariable(name, type, collection, value)
  }
})

export const setVariable = defineTool({
  name: 'set_variable',
  description: 'Change what a variable is worth in one mode of its collection.',
  execution: RUN.properties,
  input: v.strictObject({
    id: text('ID of the variable'),
    value: text(`The new value. ${WRITTEN_VALUE}`),
    mode: text('ID of the mode')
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
  description: 'Remove a variable from the document.',
  execution: RUN.edit,
  input: v.strictObject({ id: text('ID of the variable') }),
  execute(figma, { id }) {
    figma.deleteVariable(id)
    return { deleted: id }
  }
})
