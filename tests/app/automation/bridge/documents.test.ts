import { describe, expect, test } from 'bun:test'

import { getActiveTabId } from '@/app/tabs'

import { ask, OpenDocument, standInBrowser } from '#tests/helpers/automation'

standInBrowser()

/** Waits for a command that shows a page. The canvas that would present it is not here. */
async function presenting<T>(doc: OpenDocument, command: Promise<T>): Promise<T> {
  const { preparationController: controller, state } = doc.store
  const present = setInterval(() => {
    if (state.preparation?.phase !== 'preparing-render') return
    controller.acknowledgePresentation(state.sceneVersion)
  }, 0)
  return command.finally(() => clearInterval(present))
}

describe('activate_document', () => {
  test('brings a document to the front, on the page it is given', async () => {
    const doc = new OpenDocument()
    const second = doc.graph.addPage('Second').id
    const inFront = new OpenDocument()
    expect(getActiveTabId()).toBe(inFront.id)

    const answer = await presenting(doc, doc.ask('activate_document', { page_id: second }))
    expect(answer.result).toEqual({ activated: true })
    expect(answer.target).toMatchObject({ documentId: doc.id, pageId: second })
    expect(getActiveTabId()).toBe(doc.id)
    expect(doc.page).toBe(second)
  })

  test('knows only the documents that are open', async () => {
    const inFront = new OpenDocument()
    const answer = ask('activate_document', { document_id: 'missing' })
    expect(await answer.catch(String)).toContain('Document "missing" not found')
    expect(getActiveTabId()).toBe(inFront.id)
  })
})

test('an answer says what it is about, and changes its mark with the tokens', async () => {
  const doc = new OpenDocument()
  const read = async () => (await doc.ask('tool', { name: 'get_page_tree', args: {} })).target
  const before = await read()
  expect(before).toMatchObject({
    documentId: doc.id,
    documentName: doc.store.state.documentName,
    pageId: doc.page,
    tokensHash: expect.stringMatching(/^[0-9a-f]{12}$/)
  })
  const { id } = doc.graph.createCollection('Sizes')
  doc.graph.createVariable('gap', 'FLOAT', id, 4)
  expect((await read())?.tokensHash).not.toBe(before?.tokensHash)
})

describe('saving and closing never ask the person', () => {
  /** A document with a change that no file holds. */
  function unsaved() {
    const doc = new OpenDocument()
    doc.store.createShape('RECTANGLE', 0, 0, 10, 10)
    return doc
  }

  test.each([
    ['close_file', {}, 'has unsaved changes'],
    ['close_file', { unsaved: 'save' }, 'has not been saved to a file yet'],
    ['save_file', {}, 'has not been saved to a file yet'],
    // The path it can write is in the message, so that the next call gets it right.
    ['save_file', { path: '/tmp/nested/a.pen' }, '"/tmp/nested/a.fig"'],
    ['close_file', { unsaved: 'save', path: '/tmp/notes' }, '"/tmp/notes.fig"'],
    // Only the desktop app writes to a path.
    ['save_file', { path: '/tmp/never-written.fig' }, 'Could not save']
  ])('%s with %p says why it cannot, and leaves all as it was', async (command, args, why) => {
    const doc = unsaved()
    expect(await doc.ask(command, args).catch(String)).toContain(why)
    expect(doc.isOpen).toBe(true)
    expect(doc.store.hasUnsavedChanges()).toBe(true)
    expect(doc.store.hasWritableSource()).toBe(false)
    expect(doc.store.getDocumentFilePath()).toBeNull()
    expect(doc.store.state.documentName).toBe('Untitled')
  })

  test('close_file drops the changes when it is told to', async () => {
    const doc = unsaved()
    expect((await doc.ask('close_file', { unsaved: 'discard' })).result).toEqual({ closed: true })
    expect(doc.isOpen).toBe(false)
  })
})
