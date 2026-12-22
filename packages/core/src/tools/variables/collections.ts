import * as v from 'valibot'

import { text } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

const byId = v.strictObject({ id: text('Collection ID') })

export const listCollections = defineTool({
  name: 'list_collections',
  description: 'List all variable collections.',
  execution: RUN.read,
  input: v.strictObject({}),
  execute(figma) {
    const collections = figma.getLocalVariableCollections()
    return { count: collections.length, collections }
  }
})

export const getCollection = defineTool({
  name: 'get_collection',
  description: 'Get a variable collection by ID.',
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
  description: 'Create a new variable collection.',
  execution: RUN.edit,
  input: v.strictObject({ name: text('Collection name') }),
  execute: (figma, { name }) => figma.createVariableCollection(name)
})

export const deleteCollection = defineTool({
  name: 'delete_collection',
  description: 'Delete a variable collection and all its variables.',
  execution: RUN.edit,
  input: byId,
  execute(figma, { id }) {
    figma.deleteVariableCollection(id)
    return { deleted: id }
  }
})
