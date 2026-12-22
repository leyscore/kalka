import { expect, mock, test } from 'bun:test'

import type { ClipboardContents } from '@/app/editor/clipboard/last-copy'
import { browserDevice, type ClipboardReader } from '@/app/editor/clipboard/system/browser'

import { layersHTML } from '#tests/helpers/clipboard'
import { asDouble } from '#tests/helpers/doubles'

const HTML = 'text/html'
const TEXT = 'text/plain'
const layers = layersHTML('CARD')

/** A browser's clipboard with these items, each with what it holds by type. */
function clipboardOf(...items: Record<string, string>[]) {
  return {
    read: mock<ClipboardReader['read']>(async () =>
      items.map((held) =>
        asDouble<ClipboardItem>({
          types: Object.keys(held),
          getType: async (type: string) => new Blob([held[type]], { type })
        })
      )
    )
  }
}

test('asks for the HTML as it was written, or the browser would strip the layers', async () => {
  const clipboard = clipboardOf({ [HTML]: layers })
  expect(await browserDevice(clipboard).read()).toEqual({ html: layers, text: '' })
  expect(clipboard.read).toHaveBeenCalledWith({ unsanitized: [HTML] })
})

/** What the clipboard holds, and what is found there. */
const cases: [items: Record<string, string>[], contents: ClipboardContents][] = [
  [[], { html: '', text: '' }],
  [[{ 'image/png': 'pixels' }], { html: '', text: '' }],
  [[{ [TEXT]: 'Hi', [HTML]: '<p>Hi</p>' }], { html: '<p>Hi</p>', text: 'Hi' }],
  [[{ [HTML]: '<p>Hi</p>' }, { [HTML]: layers }], { html: layers, text: '' }],
  [[{ [HTML]: layers }, { [HTML]: '<p>Hi</p>', [TEXT]: 'Hi' }], { html: layers, text: 'Hi' }]
]
test.each(cases)('finds the layers and the text among %j', async (items, contents) => {
  expect(await browserDevice(clipboardOf(...items)).read()).toEqual(contents)
})

test('cannot be read when the person refuses', async () => {
  const refused = { read: () => Promise.reject(new Error('Read permission denied')) }
  expect(await browserDevice(refused).read()).toBeNull()
})
