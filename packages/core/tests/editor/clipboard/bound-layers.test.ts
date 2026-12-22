import { expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import type { ComponentPropertyReference } from '@kalka/scene-graph'

test.each(['TEXT', 'BOOLEAN', 'SLOT'] as const)(
  'a layer that follows a %s property of its component pastes into another window',
  async (type) => {
    const fields = { TEXT: 'TEXT', BOOLEAN: 'VISIBLE', SLOT: 'SLOT_CONTENT' } as const
    const reference: ComponentPropertyReference = { propertyId: '9:1', field: fields[type] }
    const editor = createEditor()
    const card = editor.graph.createNode('COMPONENT', editor.state.currentPageId, {
      name: 'Card',
      componentPropertyDefinitions: [{ id: '9:1', name: 'Shown', type, defaultValue: 'true' }]
    })
    const layer = editor.graph.createNode(type === 'SLOT' ? 'FRAME' : 'TEXT', card.id, {
      name: 'Bound',
      text: 'Hello',
      componentPropertyReferences: [reference]
    })
    editor.select([layer.id])
    const { html } = await editor.prepareCopy()

    const other = createEditor()
    await other.pasteFromHTML(html)
    const pasted = other.graph.getChildren(other.state.currentPageId)
    expect(pasted.map(({ name }) => name)).toEqual(['Bound'])
    expect(pasted[0].componentPropertyReferences).toEqual([])
  }
)
