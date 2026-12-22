import { afterEach, describe, expect, test } from 'bun:test'

import {
  designHTML,
  forgetCopy,
  lastCopiedHTML,
  rememberCopy,
  snapshotOf
} from '@/app/editor/clipboard/last-copy'
import { readClipboardHTML } from '@/app/editor/clipboard/read'
import { createEditorStore } from '@/app/editor/session/create'

import { clipboardWith, layersHTML, payloadOf } from '#tests/helpers/clipboard'

const mine = layersHTML('MINE')
const theirs = layersHTML('THEIRS')

afterEach(forgetCopy)

describe('which layers are pasted', () => {
  test.each([
    ['the ones on the clipboard', { html: theirs, text: '' }, theirs],
    ['the last copy when the clipboard cannot be read', null, mine],
    ['the last copy when only its text is left', { html: '<meta>', text: 'Card' }, mine],
    ['none when something else was copied since', { html: '<p>Hi</p>', text: 'Hi' }, null],
    ['none when the clipboard was emptied', { html: '', text: '' }, null]
  ])('%s', (_, contents, expected) => {
    rememberCopy(payloadOf(mine, 'Card'))
    expect(designHTML(contents)).toBe(expected)
  })

  test('none before anything was copied, even if nothing can be read', () => {
    expect(designHTML(null)).toBeNull()
    expect(designHTML({ html: '', text: 'Card' })).toBeNull()
  })

  test('a last copy that has no layers is not pasted as such', () => {
    rememberCopy(payloadOf('<p>Card</p>', 'Card'))
    expect(lastCopiedHTML()).toBe('<p>Card</p>')
    expect(designHTML(null)).toBeNull()
  })

  test('they are read from the computer', async () => {
    rememberCopy(payloadOf(mine))
    expect(await readClipboardHTML(clipboardWith({ html: theirs }))).toBe(theirs)
    expect(await readClipboardHTML(clipboardWith(null))).toBe(mine)
  })
})

describe('the exact layers of the last copy', () => {
  async function copyCard() {
    const store = createEditorStore()
    store.select([store.graph.createNode('RECTANGLE', store.state.currentPageId).id])
    const copy = await store.prepareCopy()
    rememberCopy(copy)
    return copy
  }

  test('are found again though the browser rewrote the HTML around them', async () => {
    const { html, snapshot } = await copyCard()
    // Chrome gives back double quotes and escapes the comments the layers are in.
    const rewritten = html.replaceAll("'", '"').replaceAll('<!--', '&lt;!--')
    expect(rewritten).not.toBe(html)
    expect(snapshot).toBeDefined()
    expect(snapshotOf(html)).toBe(snapshot)
    expect(snapshotOf(rewritten)).toBe(snapshot)
  })

  test('are not taken for those of another copy', async () => {
    const { html } = await copyCard()
    expect(snapshotOf(html.replace('(figma)', '(figma)A'))).toBeUndefined()
    expect(snapshotOf(html.replace('(figmeta)', '(figmeta)A'))).toBeUndefined()
    expect(snapshotOf('')).toBeUndefined()
    forgetCopy()
    expect(snapshotOf(html)).toBeUndefined()
  })
})
