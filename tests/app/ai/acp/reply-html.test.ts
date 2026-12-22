import { afterEach, describe, expect, test } from 'bun:test'

import {
  claimReplyHTML,
  clearReplyHTML,
  createReplyHTMLReader,
  readFenceHeader
} from '@/app/ai/acp/reply-html'
import { readHTMLPreviewInput } from '@/app/ai/preview/input'

/** A preview that keeps what each block's stream would draw. */
function recordingPreview() {
  const inputs = new Map<string, string>()
  const finished: string[] = []
  return {
    inputs,
    finished,
    start: (id: string) => void inputs.set(id, ''),
    delta: (id: string, chunk: string) => void inputs.set(id, (inputs.get(id) ?? '') + chunk),
    finish: (id: string) => void finished.push(id)
  }
}

/** Feeds `text` to a reader in pieces of `size` characters, as a reply streams. */
function stream(reader: ReturnType<typeof createReplyHTMLReader>, text: string, size: number) {
  let shown = ''
  for (let at = 0; at < text.length; at += size) shown += reader.read(text.slice(at, at + size))
  return shown + reader.close()
}

const REPLY = [
  'Writing the hero now.',
  '```kalka-html name=hero replace_id=12:3',
  '<section class="hero"><h1>Signal</h1>',
  '<p>Code `inline` stays</p></section>',
  '```',
  'Then the queue.'
].join('\n')

afterEach(() => clearReplyHTML())

describe('reply HTML', () => {
  test.each([1, 3, 7, 1000])(
    'hides the block from the chat and draws it as it streams, in pieces of %i',
    (size) => {
      const preview = recordingPreview()
      const shown = stream(createReplyHTMLReader(preview), REPLY, size)

      expect(shown).toBe('Writing the hero now.\n\nThen the queue.')
      const [input] = [...preview.inputs.values()]
      expect(readHTMLPreviewInput(input ?? '')).toEqual({
        replace_id: '12:3',
        html: '<section class="hero"><h1>Signal</h1>\n<p>Code `inline` stays</p></section>'
      })
    }
  )

  test('a write_html naming the block writes it where its header placed it', () => {
    const preview = recordingPreview()
    stream(createReplyHTMLReader(preview), REPLY, 5)

    const claimed = claimReplyHTML({ html: '@reply:hero' })
    if (!claimed || 'error' in claimed) throw new Error('The block was not claimed')
    expect(claimed.args).toEqual({
      replace_id: '12:3',
      html: '<section class="hero"><h1>Signal</h1>\n<p>Code `inline` stays</p></section>'
    })
    claimed.done()
    expect(preview.finished).toHaveLength(1)
    // A block is written once.
    expect(claimReplyHTML({ html: '@reply:hero' })).toHaveProperty('error')
  })

  test('a call with its own HTML is left alone, and one naming no block says so', () => {
    expect(claimReplyHTML({ html: '<div></div>' })).toBeNull()
    expect(claimReplyHTML({ html: '@reply' })).toHaveProperty('error')
  })

  test('reads a header’s placement and drops what write_html does not take', () => {
    expect(readFenceHeader(' name=page x=0 y="120" insert_index=2 color=red')).toEqual({
      name: 'page',
      placement: { x: 0, y: 120, insert_index: 2 }
    })
  })
})
