import { describe, expect, test } from 'bun:test'

import { confirmDocumentClose, type CloseChoice } from '@/app/document/close/controller'

/** An edited document. `save` answers as the Save dialog and the write do. */
function edited(save: (document: { dirty: boolean }) => boolean) {
  const document = {
    dirty: true,
    saves: 0,
    hasUnsavedChanges: () => document.dirty,
    async saveFigFile() {
      document.saves++
      return save(document)
    }
  }
  return document
}

const answer = (choice: CloseChoice) => () => Promise.resolve(choice)

describe('closing a document', () => {
  test('asks nothing about a document with nothing to save', async () => {
    const document = edited(() => true)
    document.dirty = false
    let asked = false
    const result = await confirmDocumentClose(document, async () => {
      asked = true
      return 'cancel'
    })
    expect({ result, asked, saves: document.saves }).toEqual({
      result: 'saved',
      asked: false,
      saves: 0
    })
  })

  test('saves only when asked to', async () => {
    const document = edited(() => true)
    expect(await confirmDocumentClose(document, answer('discard'))).toBe('discard')
    expect(await confirmDocumentClose(document, answer('cancel'))).toBe('cancel')
    expect(document.saves).toBe(0)
  })

  test('closes once everything is saved, not when the Save dialog is cancelled or edits follow', async () => {
    const saved = edited((document) => {
      document.dirty = false
      return true
    })
    expect(await confirmDocumentClose(saved, answer('save'))).toBe('saved')
    const cancelled = edited(() => false)
    expect(await confirmDocumentClose(cancelled, answer('save'))).toBe('cancel')
    const editedMeanwhile = edited(() => true)
    expect(await confirmDocumentClose(editedMeanwhile, answer('save'))).toBe('cancel')
  })

  test('stays open when the save fails, and says why', async () => {
    const document = edited(() => {
      throw new Error('The disk is full')
    })
    await expect(confirmDocumentClose(document, answer('save'))).rejects.toThrow('The disk is full')
  })
})
