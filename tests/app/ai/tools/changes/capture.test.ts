import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import type { UIMessage } from 'ai'

import { restoreMessages, snapshotMessages } from '@/app/ai/chat/history/messages'
import { changePreviewSize } from '@/app/ai/chat/preferences'
import { startRun } from '@/app/ai/tools'
import { clipChangedJSX } from '@/app/ai/tools/changes/capture'
import { clearToolChanges, readToolChange } from '@/app/ai/tools/changes/store'

import { openAgentDocument, type AgentDocument } from '#tests/helpers/chat/agent-document'

const CARD = { name: 'Card', width: 100, height: 60 }

let document: AgentDocument

beforeEach(() => {
  document = openAgentDocument()
  // Nothing draws here, so a change is recorded without pictures.
  changePreviewSize.value = 'off'
})

afterEach(() => {
  clearToolChanges()
  document.close()
})

const layer = (id: string) => document.store.graph.getNode(id)

/** A frame on the page on screen, or on another. */
function addFrame(props: object = {}, pageId = document.store.state.currentPageId): string {
  return document.store.graph.createNode('FRAME', pageId, { ...CARD, ...props }).id
}

/** The agent paints a frame; `call` names that call. */
const paint = (id: string, color: string, call: string) =>
  document.runTool('set_fill', { id, color }, call)

describe('what a call changed', () => {
  test('is kept as the JSX of its layers before and after, without the others', async () => {
    const card = addFrame()
    addFrame({ name: 'Untouched', x: 300 })

    await paint(card, '#ff0000', 'paint')

    const change = readToolChange('paint')
    expect(change?.nodeIds).toEqual([card])
    expect(change?.jsx.before).toContain('name="Card"')
    expect(change?.jsx.before).not.toContain('#FF0000')
    expect(change?.jsx.after).toContain('#FF0000')
    expect(change?.images).toBeUndefined()
  })

  test('is kept with the page it is on, also when nobody looks at that page', async () => {
    const settings = document.store.graph.addPage('Settings').id
    const profile = addFrame({ name: 'Profile' }, settings)

    await paint(profile, '#ff0000', 'paint')

    const { pageId, nodeIds, jsx } = readToolChange('paint') ?? {}
    expect(pageId).toBe(settings)
    expect(nodeIds).toEqual([profile])
    expect(jsx?.after).toContain('#FF0000')
  })

  test('is nothing when it only read, or wrote what was there', async () => {
    const card = addFrame()
    await document.runTool('get_node', { id: card }, 'look')
    await paint(card, '#123456', 'paint')
    await paint(card, '#123456', 'paint the same')

    expect(readToolChange('look')).toBeNull()
    expect(readToolChange('paint')).not.toBeNull()
    expect(readToolChange('paint the same')).toBeNull()
  })

  test('has no "after" for a layer it deleted, which Undo brings back', async () => {
    const card = addFrame()
    await document.runTool('delete_node', { id: card }, 'delete')

    expect(readToolChange('delete')).toMatchObject({ nodeIds: [card], jsx: { after: '' } })
    document.store.undo.undo()
    expect(layer(card)?.name).toBe('Card')
  })

  test('is saved with the conversation and there again when it is reopened', async () => {
    const card = addFrame()
    const input = { id: card, color: '#00ff00' }
    await document.runTool('set_fill', input, 'paint')
    const recorded = readToolChange('paint')
    const call = { type: 'tool-set_fill', toolCallId: 'paint', input } as const
    const reply: UIMessage = {
      id: 'reply',
      role: 'assistant',
      parts: [{ ...call, state: 'output-available', output: { id: card } }]
    }

    const saved = snapshotMessages([reply])
    clearToolChanges()
    expect(readToolChange('paint')).toBeNull()
    restoreMessages(saved)

    expect(recorded).not.toBeNull()
    expect(readToolChange('paint')).toEqual(recorded)
  })
})

test('diff_changes tells all the reply did to the page so far', async () => {
  const card = addFrame()
  startRun(document.store, 10)
  await paint(card, '#ff0000', 'paint')
  await document.runTool('node_resize', { id: card, width: 240, height: CARD.height }, 'widen')

  expect(await document.runTool('diff_changes', {})).toMatchObject({
    diff: [`@@ /Page 1/Card #${card}`, '-w={100}', '+w={240}', '+bg="#FF0000"'].join('\n')
  })
})

test('calls made together are undone and redone one by one', async () => {
  const left = addFrame({ name: 'Left' })
  const right = addFrame({ name: 'Right' })
  const widths = () => [layer(left)?.width, layer(right)?.width]
  const widen = (id: string, width: number) =>
    document.runTool('node_resize', { id, width, height: CARD.height }, `widen ${id}`)

  await Promise.all([widen(left, 200), widen(right, 300)])
  expect(widths()).toEqual([200, 300])

  const { undo } = document.store
  undo.undo()
  expect(widths()).toEqual([200, 100])
  undo.undo()
  expect(widths()).toEqual([100, 100])
  // Had each kept the whole page, redoing the first would bring the second back with it.
  undo.redo()
  expect(widths()).toEqual([200, 100])
})

test('sources too long to keep whole keep what differs', () => {
  const rows = Array.from({ length: 3000 }, (_, row) => `<Rectangle name="R${row}" />\n`).join('')
  const [before, after] = clipChangedJSX(`${rows}<Text>Old</Text>`, `${rows}<Text>New</Text>`)

  expect(before).toStartWith('…\n')
  expect(before).toContain('<Text>Old</Text>')
  expect(after).toContain('<Text>New</Text>')
  expect(before.length).toBeLessThan(rows.length)
  // Short ones are kept as they are.
  expect(clipChangedJSX('<A />', '<B />')).toEqual(['<A />', '<B />'])
})

test('CanvasKit loads only for a tool that computes with it, not for HTML', async () => {
  const { store, runTool } = document
  const load = spyOn(store, 'loadCanvasKit')
  await runTool('get_selection', {})
  await runTool('write_html', { html: '<div style="width:100px;height:80px">Card</div>' })
  const [card] = store.graph.getChildren(store.state.currentPageId)
  await runTool('get_html', { id: card.id })
  expect(load).not.toHaveBeenCalled()

  await runTool('group_nodes', { ids: [card.id, 'missing'] })
  expect(load).toHaveBeenCalledTimes(1)
})
