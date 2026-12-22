import { beforeAll, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { limitToSelection } from '@/app/automation/bridge/selection-scope'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

type Args = Record<string, unknown>

/** A selected card with a title, and a layer beside it. */
let store: EditorStore
let card: string
let title: string
let other: string

beforeAll(() => {
  const graph = new SceneGraph()
  const add = (name: string, parent: string) => graph.createNode('FRAME', parent, { name }).id
  const [page] = graph.getPages()
  card = add('Card', page.id)
  title = add('Title', card)
  other = add('Other', page.id)
  store = createEditorStore(graph)
  store.select([card])
})

const limit = (tool: string, args: Args = {}) => limitToSelection(store, tool, args)

describe('an MCP server that shares only the selection', () => {
  test('lets calls name the selected layers and those inside', () => {
    const calls: [tool: string, args: Args][] = [
      ['get_node', { id: title }],
      ['get_page_tree', { root_id: card }],
      ['get_variable_defs', { nodeId: title }],
      // As in the links of Figma.
      ['get_metadata', { nodeId: title.replace(':', '-') }],
      ['find_nodes', { root_id: title, page: 'Page 1' }]
    ]
    for (const [tool, args] of calls) expect(limit(tool, args)).toEqual(args)
  })

  test('points the calls that name no layer at the selection', () => {
    expect(limit('describe')).toEqual({ ids: [card] })
    expect(limit('export_image', { scale: 2 })).toEqual({ scale: 2, ids: [card] })
    expect(limit('find_nodes', { name: 'Title', within: 'document' })).toEqual({
      name: 'Title',
      within: 'selection'
    })
    // These read it by themselves.
    for (const tool of ['get_selection', 'get_metadata']) expect(limit(tool)).toEqual({})
  })

  test('refuses what reaches further', () => {
    const refused: [tool: string, args: Args, why: RegExp][] = [
      ['get_node', { id: other }, /outside/],
      ['describe', { ids: [title, other] }, /outside/],
      ['get_metadata', { nodeId: other }, /outside/],
      ['find_nodes', { root_id: other }, /outside/],
      ['get_page_tree', {}, /root_id/],
      ['export_image', { ids: [card], path: 'card.png' }, /Writing files/],
      ['search_design_system', { query: 'x' }, /unavailable/],
      ['delete_node', { id: title }, /unavailable/]
    ]
    for (const [tool, args, why] of refused) expect(() => limit(tool, args)).toThrow(why)
  })

  test('shares nothing when nothing is selected', () => {
    store.clearSelection()
    try {
      expect(() => limit('get_selection')).toThrow(/Nothing is selected/)
    } finally {
      store.select([card])
    }
  })
})
