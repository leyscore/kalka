import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import type { ClipboardPayload } from '@kalka/core/editor'

import { forgetCopy, lastCopiedHTML, rememberCopy } from '@/app/editor/clipboard/last-copy'
import {
  pasteClipboardToReplace,
  pasteOverSelection,
  selectionCenter
} from '@/app/editor/clipboard/paste-on-selection'
import {
  clipboardOn,
  executeClipboardCommand,
  type SystemClipboard
} from '@/app/editor/clipboard/system'
import { createEditorStore } from '@/app/editor/session/create'
import { toast } from '@/app/shell/ui'

import { expectDefined } from '#tests/helpers/assert'
import { clipboardWith, fullClipboard, layersHTML, payloadOf } from '#tests/helpers/clipboard'

const SVG = '<svg viewBox="0 0 10 10"><rect id="square" width="10" height="10"/></svg>'
/** A clipboard Kalka may write to but not read, as when the person refuses. */
const unreadable = clipboardOn(clipboardWith(null))

type Store = ReturnType<typeof createEditorStore>
type Layer = Parameters<Store['graph']['createNode']>[2]

function openWith(layer: Layer = { name: 'Card' }, type: 'RECTANGLE' | 'TEXT' = 'RECTANGLE') {
  const store = createEditorStore()
  const card = store.graph.createNode(type, store.state.currentPageId, layer)
  store.select([card.id])
  return { store, card, layers: () => store.graph.getChildren(store.state.currentPageId) }
}

function onlySelected({ graph, state }: Store) {
  expect(state.selectedIds.size).toBe(1)
  const [id] = state.selectedIds
  return expectDefined(graph.getNode(id), 'the selected layer')
}

const startClean = () => {
  forgetCopy()
  toast.toasts.value = []
}
beforeEach(startClean)
afterEach(startClean)

describe('copying', () => {
  test('starts writing before the layers are ready', async () => {
    const { store } = openWith()
    const { promise, resolve } = Promise.withResolvers<ClipboardPayload>()
    store.prepareCopy = () => promise
    const device = clipboardWith(null)
    const write = spyOn(device, 'write')
    const copying = clipboardOn(device).copy(store)
    expect(write).toHaveBeenCalledTimes(1)
    resolve(payloadOf(layersHTML('CARD'), 'Card'))
    expect(await copying).toBe(true)
    expect(lastCopiedHTML()).toBe(layersHTML('CARD'))
  })

  test('forgets the last copy when the new one could not be written', async () => {
    rememberCopy(payloadOf(layersHTML('OLD')))
    expect(await clipboardOn(fullClipboard).copy(openWith().store)).toBe(false)
    expect(lastCopiedHTML()).toBe('')
  })

  test('does nothing without a selection, or with nothing to copy', async () => {
    const { store } = openWith()
    store.prepareCopy = async () => payloadOf('')
    expect(await unreadable.copy(store)).toBe(false)
    expect(await unreadable.copy(createEditorStore())).toBe(false)
  })

  test('fails without a fuss when the layers cannot be encoded', async () => {
    const { store } = openWith()
    store.prepareCopy = () => Promise.reject(new Error('Out of memory'))
    expect(await unreadable.copy(store)).toBe(false)
  })
})

describe('cutting', () => {
  test('takes the layers away once they are copied', async () => {
    const { store, layers } = openWith()
    expect(await executeClipboardCommand(store, 'cut', undefined, unreadable)).toBe(true)
    expect(layers()).toEqual([])
    expect(lastCopiedHTML()).not.toBe('')
  })

  test('leaves them when they were not copied', async () => {
    const { store, layers } = openWith()
    const full = clipboardOn(fullClipboard)
    expect(await executeClipboardCommand(store, 'cut', undefined, full)).toBe(false)
    expect(layers()).toHaveLength(1)
  })

  test('leaves everything when something else was selected in the meantime', async () => {
    const { store, layers } = openWith()
    const button = store.graph.createNode('RECTANGLE', store.state.currentPageId)
    const { promise: copied, resolve } = Promise.withResolvers<boolean>()
    const slow: SystemClipboard = { copy: () => copied, paste: async () => false }
    const cutting = executeClipboardCommand(store, 'cut', undefined, slow)
    store.select([button.id])
    resolve(true)
    expect(await cutting).toBe(false)
    expect(layers()).toHaveLength(2)
  })
})

describe('pasting', () => {
  test('gives back the exact layers that were copied, as others', async () => {
    const outline = { windingRule: 'NONZERO', commandsBlob: new Uint8Array([0, 1, 2]) } as const
    const { store, card } = openWith(
      { name: 'Title', text: 'Hi', textAutoResize: 'WIDTH_AND_HEIGHT', fillGeometry: [outline] },
      'TEXT'
    )
    await unreadable.copy(store)
    expect(await unreadable.paste(store)).toBe(true)
    const pasted = onlySelected(store)
    expect(pasted.id).not.toBe(card.id)
    expect(pasted).toMatchObject({ name: 'Title', textAutoResize: 'WIDTH_AND_HEIGHT' })
    expect(pasted.fillGeometry).toEqual([outline])
    // Each has its own bytes, or a change to one would show in the other.
    expect(pasted.fillGeometry[0].commandsBlob).not.toBe(card.fillGeometry[0].commandsBlob)
  })

  test('prefers the layers of another document to the last copy', async () => {
    await unreadable.copy(openWith({ name: 'Mine' }).store)
    const { html } = await openWith({ name: 'Theirs' }).store.prepareCopy()
    const store = createEditorStore()
    expect(await clipboardOn(clipboardWith({ html })).paste(store)).toBe(true)
    expect(onlySelected(store).name).toBe('Theirs')
  })

  test('lands where the cursor is', async () => {
    const { store } = openWith()
    await unreadable.copy(store)
    const paste = spyOn(store, 'pasteSnapshot')
    await executeClipboardCommand(store, 'paste', { x: 150, y: 250 }, unreadable)
    expect(paste.mock.calls[0]?.[1]).toEqual({ x: 150, y: 250 })
  })

  test('draws copied SVG code as layers, unless there are layers too', async () => {
    const drawn = createEditorStore()
    expect(await clipboardOn(clipboardWith({ text: SVG })).paste(drawn, { x: 50, y: 50 })).toBe(
      true
    )
    const [frame] = drawn.graph.getChildren(drawn.state.currentPageId)
    expect(frame).toMatchObject({ type: 'FRAME', x: 45, y: 45 })
    expect(drawn.graph.getChildren(frame.id)).toMatchObject([{ name: 'square' }])

    const store = createEditorStore()
    store.pasteFromHTML = mock(async () => undefined)
    const both = clipboardWith({ html: '<!--(kalka)layers(/kalka)-->', text: SVG })
    expect(await clipboardOn(both).paste(store)).toBe(true)
    expect(store.pasteFromHTML).toHaveBeenCalledTimes(1)
    expect(store.graph.getChildren(store.state.currentPageId)).toEqual([])
  })

  test('adds nothing when something else was copied since', async () => {
    rememberCopy(payloadOf(layersHTML('OLD'), 'Card'))
    const store = createEditorStore()
    for (const contents of [{ html: '<p>News</p>', text: 'News' }, {}])
      expect(await clipboardOn(clipboardWith(contents)).paste(store)).toBe(false)
    expect(store.graph.getChildren(store.state.currentPageId)).toEqual([])
  })
})

describe('within Kalka only, from the mobile toolbar', () => {
  test('copies from one document to another', async () => {
    const { store } = openWith({ name: 'Card', width: 70 })
    expect(await store.mobileCopy()).toBe(true)
    const other = createEditorStore()
    await other.mobilePaste()
    expect(onlySelected(other)).toMatchObject({ name: 'Card', width: 70 })
  })

  test('cuts, and has nothing to copy without a selection', async () => {
    const { store, layers } = openWith()
    expect(await store.mobileCut()).toBe(true)
    expect(layers()).toEqual([])
    expect(await store.mobileCopy()).toBe(false)
  })
})

describe('on the selected layers', () => {
  async function copyThenSelectAnother() {
    const { store } = openWith({ name: 'Copied', x: 0, y: 0, width: 20, height: 20 })
    await unreadable.copy(store)
    const box = { x: 100, y: 200, width: 80, height: 40 }
    const target = store.graph.createNode('RECTANGLE', store.state.currentPageId, box)
    store.select([target.id])
    return { store, target }
  }

  test('the copied ones can take their place', async () => {
    const { store, target } = await copyThenSelectAnother()
    await pasteClipboardToReplace(store)
    expect(store.graph.getNode(target.id)).toBeUndefined()
    expect(onlySelected(store).name).toBe('Copied')
    expect(toast.toasts.value).toEqual([])
  })

  test('the copied ones can land on their middle', async () => {
    const { store, target } = await copyThenSelectAnother()
    expect(selectionCenter(store)).toEqual({ x: 140, y: 220 })
    await pasteOverSelection(store)
    expect(store.graph.getNode(target.id)).toBeDefined()
    expect(onlySelected(store)).toMatchObject({ name: 'Copied', x: 130, y: 210 })
  })

  test('tells the person when there is nothing to paste', async () => {
    await pasteClipboardToReplace(openWith().store)
    expect(toast.toasts.value).toHaveLength(1)
  })
})
