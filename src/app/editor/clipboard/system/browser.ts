import copy from 'copy-to-clipboard'

import type { ClipboardPayload } from '@kalka/core/editor'

import { isDesignClipboardHTML } from '../html'
import type { ClipboardContents } from '../last-copy'
import type { ClipboardDevice } from './device'

/** The part of the browser's clipboard that reads. Only some browsers know `unsanitized`. */
export interface ClipboardReader {
  read(options?: { unsanitized?: string[] }): Promise<ClipboardItems>
}

function pageClipboard(): ClipboardReader | undefined {
  if (!('navigator' in globalThis)) return undefined
  const { clipboard } = navigator as Partial<Navigator>
  return typeof clipboard?.read === 'function' ? clipboard : undefined
}

async function write(copying: Promise<ClipboardPayload>): Promise<boolean> {
  let ready: ClipboardPayload | null = null
  const copied = copying.then((payload) => (ready = payload))
  const blob = async (type: string, content: 'html' | 'plainText') =>
    new Blob([(await copied)[content]], { type })

  return copy('', {
    format: 'text/html',
    onCopy(data) {
      if (!('DataTransfer' in globalThis) || !(data instanceof DataTransfer))
        return new ClipboardItem({
          'text/html': blob('text/html', 'html'),
          'text/plain': blob('text/plain', 'plainText')
        })
      // The old way to copy, for browsers without the other, is over when this returns.
      if (!ready) throw new Error('The copy is not ready yet')
      if (ready.html) data.setData('text/html', ready.html)
      if (ready.plainText) data.setData('text/plain', ready.plainText)
      return undefined
    }
  })
}

async function contentsOf(items: ClipboardItems): Promise<ClipboardContents> {
  const contents = { html: '', text: '' }
  for (const item of items) {
    const read = async (type: string) =>
      item.types.includes(type) ? (await item.getType(type)).text() : ''
    contents.text ||= await read('text/plain')
    if (!isDesignClipboardHTML(contents.html))
      contents.html = (await read('text/html')) || contents.html
  }
  return contents
}

export function browserDevice(clipboard = pageClipboard()): ClipboardDevice {
  return {
    write,
    async read() {
      if (!clipboard) return null
      try {
        // Chromium cleans HTML up unless asked not to, and the empty elements that carry copied
        // layers go with it.
        return await contentsOf(await clipboard.read({ unsanitized: ['text/html'] }))
      } catch (error) {
        console.warn('[Clipboard] Could not read the browser clipboard:', error)
        return null
      }
    }
  }
}
