import { afterEach, beforeEach, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { agentTask, sharedRequest } from '@/app/automatic-agents/run'
import type { AutomaticAgent } from '@/app/automatic-agents/settings'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

let store: EditorStore

const reader: AutomaticAgent = {
  id: 'a1',
  name: 'Fern',
  when: 'ready',
  access: 'look',
  task: ' Check the contrast '
}

beforeEach(() => {
  store = createEditorStore(new SceneGraph())
})

afterEach(() => {
  store.preparationController.dispose()
})

test('a task names the frames it is about', () => {
  const frame = store.graph.createNode('FRAME', store.state.currentPageId, { name: 'Pricing' })
  const task = agentTask(store, reader, [frame.id, 'gone'])
  expect(task).toStartWith('Your task: Check the contrast\n')
  expect(task).toContain(JSON.stringify({ id: frame.id, name: 'Pricing', type: 'FRAME' }))
  expect(agentTask(store, reader, [])).toBe('Your task: Check the contrast')
})

test('agents that share a conversation keep their own rights', () => {
  const drawer: AutomaticAgent = { ...reader, id: 'a2', name: 'Orbit', access: 'draw' }
  const request = sharedRequest(store, [reader, drawer], [])
  const [, first, second] = request.split(/\n\n\d\. /)
  expect(first).toContain('As Fern.')
  expect(first).toContain('Change nothing')
  expect(second).toContain('As Orbit.')
  expect(second).not.toContain('Change nothing')
})
