import * as v from 'valibot'

import { text } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

const byId = v.strictObject({ id: text('ID of the collection') })

export const listCollections = defineTool({
  name: 'list_collections',
  description: 'List the variable collections of the document, with their modes.',
  execution: RUN.read,
  input: v.strictObject({}),
  execute(figma) {
    const all = figma.getLocalVariableCollections()
    return { collections: all, count: all.length }
  }
})

export const getCollection = defineTool({
  name: 'get_collection',
  description: 'Look up one variable collection, with the mode it is in now.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: byId,
  execute(figma, { id }) {
    const found = figma.getVariableCollectionById(id)
    return found
      ? { ...found, activeModeId: figma.graph.getActiveModeId(id) }
      : notFound(id, 'Collection')
  }
})

export const createCollection = defineTool({
  name: 'create_collection',
  description: 'Add an empty variable collection to the document.',
  execution: RUN.edit,
  input: v.strictObject({ name: text('Name for the collection') }),
  execute: (figma, { name }) => figma.createVariableCollection(name)
})

export const deleteCollection = defineTool({
  name: 'delete_collection',
  description: 'Remove a variable collection from the document, along with every variable in it.',
  execution: RUN.edit,
  input: byId,
  execute(figma, { id }) {
    figma.deleteVariableCollection(id)
    return { deleted: id }
  }
})
