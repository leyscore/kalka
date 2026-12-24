import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { computeImageHash } from '@kalka/scene-graph/images'

import { resolveFigmaClipboardImages } from '@/app/editor/clipboard/figma-images'

const LINK = 'https://s3-alpha-sig.figma.com/photo'
const photo = new Uint8Array([1, 2, 3])
const hash = computeImageHash(photo)

/** Figma's two answers, unless a test has others: the links, then the image behind each. */
function figma({
  links = () => Response.json({ error: false, status: 200, meta: { s3_urls: { [hash]: LINK } } }),
  image = () => new Response(photo)
}: {
  links?: () => Response | Promise<Response>
  image?: () => Response | Promise<Response>
} = {}) {
  const asked: { url: string; init: RequestInit }[] = []
  const answer = async (url: string, init: RequestInit) => {
    asked.push({ url, init })
    // A server that does not answer is given up on when the request's signal says so.
    const givenUp = new Promise<never>((_, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason))
    })
    return Promise.race([url === LINK ? image() : links(), givenUp])
  }
  return { asked, answer }
}
const silence = () => Promise.withResolvers<Response>().promise

let warn = spyOn(console, 'warn')
beforeEach(() => {
  warn = spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => warn.mockRestore())

/** The images given up on. Work that other tests left may warn of something else meanwhile. */
const givenUpOn = () =>
  warn.mock.calls.map(([message]) => String(message)).filter((message) => message.includes(hash))

test('downloads each image once, from the file it was copied in', async () => {
  const { asked, answer } = figma()
  const images = await resolveFigmaClipboardImages('a/b', [hash, hash], answer)
  expect([...images]).toEqual([[hash, photo]])
  expect(asked.map(({ url }) => url)).toEqual([
    'https://www.figma.com/file/a%2Fb/image/batch',
    LINK
  ])
  expect(JSON.parse(String(asked[0].init.body))).toEqual({
    sha1s: [hash],
    needs_compressed_textures: false
  })
})

test('asks Figma nothing when no image is wanted', async () => {
  const { asked, answer } = figma()
  expect((await resolveFigmaClipboardImages('file', [], answer)).size).toBe(0)
  expect(asked).toEqual([])
})

describe('an image is left out', () => {
  test.each([
    ['when it is not the one named', () => new Response('another')],
    ['when it is gone', () => new Response(null, { status: 404 })],
    ['when it takes too long', silence]
  ])('%s', async (_, image) => {
    const { answer } = figma({ image })
    expect((await resolveFigmaClipboardImages('file', [hash], answer, 5)).size).toBe(0)
    expect(givenUpOn()).toHaveLength(1)
  })

  test('without a word when Figma has no link to it', async () => {
    const { answer } = figma({ links: () => Response.json({ meta: { s3_urls: { [hash]: '' } } }) })
    expect((await resolveFigmaClipboardImages('file', [hash], answer)).size).toBe(0)
    expect(givenUpOn()).toEqual([])
  })
})

test.each([
  ['refuses', () => Response.json({}, { status: 503 }), 'status 503'],
  ['says it failed', () => Response.json({ error: true }), 'invalid image response'],
  ['does not answer', silence, 'timed out']
])('none can be had when Figma %s', async (_, links, reason) => {
  const { answer } = figma({ links })
  await expect(resolveFigmaClipboardImages('file', [hash], answer, 5)).rejects.toThrow(reason)
})
