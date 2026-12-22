import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { drawingAddress, trustedDrawingURL } from '@/app/editor/vectorize/drawing'
import { requestDrawing, VectorizerKeyError } from '@/app/editor/vectorize/request'
import { VECTORIZER_IDS, vectorizerOf, type VectorizerID } from '@/app/editor/vectorize/services'
import { appCredentialRefs } from '@/app/settings/credentials/persistence'
import { credentialKey } from '@/app/settings/credentials/reference'

import { fetchStub } from '#tests/helpers/fetch'

const PNG = new Uint8Array([137, 80, 78, 71])
const DRAWING = '<svg xmlns="http://www.w3.org/2000/svg"/>'
const FROM: Record<VectorizerID, string> = {
  recraft: 'https://cdn.recraft.ai/1.svg',
  fal: 'https://v3.fal.media/1.svg'
}

let answers: Response[] = []
let requests: Request[] = []
let fetching = spyOn(globalThis, 'fetch')
beforeEach(() => {
  requests = []
  fetching = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async (input, init) => {
      requests.push(new Request(input, init))
      const answer = answers.shift()
      if (!answer) throw new TypeError('Failed to fetch')
      return answer
    })
  )
})
afterEach(() => fetching.mockRestore())

/** A response as fetch gives it, which knows where it came from. */
function from(url: string, body: string): Response {
  return Object.defineProperty(new Response(body), 'url', { value: url })
}

const draw = (id: VectorizerID, png = PNG) => requestDrawing(vectorizerOf(id), png, 'my-key')

describe('having a picture drawn again', () => {
  test.each([...VECTORIZER_IDS])('%s gets the picture and gives a drawing', async (id) => {
    answers = [Response.json({ image: { url: FROM[id] } }), from(FROM[id], DRAWING)]
    expect(await draw(id)).toBe(DRAWING)
    expect(requests.map(({ url }) => url)).toEqual([vectorizerOf(id).endpoint, FROM[id]])
    const [asked, download] = requests
    expect(asked.headers.get('authorization')).toEndWith(' my-key')
    expect(download.headers.get('authorization')).toBeNull()
    expect(requests.map(({ redirect }) => redirect)).toEqual(['error', 'error'])
  })

  test('each service takes the picture its own way', async () => {
    answers = [Response.json({}), Response.json({})]
    await expect(draw('recraft')).rejects.toThrow('Recraft returned no SVG URL')
    await expect(draw('fal')).rejects.toThrow('fal.ai returned no SVG URL')
    const file = (await requests[0].formData()).get('file')
    if (!(file instanceof File)) throw new Error('No file was sent')
    expect([file.name, file.type]).toEqual(['image.png', 'image/png'])
    expect(await file.bytes()).toEqual(PNG)
    expect(await requests[1].json()).toEqual({ image_url: 'data:image/png;base64,iVBORw==' })
  })

  test('a refused key is told apart from any other refusal', async () => {
    answers = [new Response('', { status: 401 }), new Response(' No credit left ', { status: 402 })]
    await expect(draw('fal')).rejects.toBeInstanceOf(VectorizerKeyError)
    await expect(draw('fal')).rejects.toThrow('fal.ai vectorization failed (402): No credit left')
  })

  test('a drawing is not taken from another site, before or after the request', async () => {
    answers = [Response.json({ url: 'https://example.com/1.svg' })]
    await expect(draw('recraft')).rejects.toThrow('untrusted')
    expect(requests).toHaveLength(1)
    answers = [Response.json({ url: FROM.recraft }), from('https://example.com/1.svg', DRAWING)]
    await expect(draw('recraft')).rejects.toThrow('untrusted')
  })

  test('a drawing that cannot be fetched, and a picture too large to send, say so', async () => {
    answers = [Response.json({ url: FROM.fal })]
    await expect(draw('fal')).rejects.toThrow('could not be downloaded')
    await expect(draw('fal', new Uint8Array(5 * 1024 * 1024 + 1))).rejects.toThrow('too large')
    expect(requests).toHaveLength(2)
  })
})

test('the drawing is found wherever an answer puts it', () => {
  const file = { url: 'https://fal.media/1.svg' }
  for (const answer of [
    file,
    { image: file },
    { data: [file, { url: 'https://fal.media/2.svg' }] },
    { images: [file] },
    { data: { image: file } },
    { image: {}, data: [], images: { data: { images: [file] } } }
  ]) {
    expect(drawingAddress(answer)).toBe(file.url)
  }
  for (const answer of [null, [file], 'text', { url: '' }, { image: 'text' }]) {
    expect(drawingAddress(answer)).toBeNull()
  }
})

test('only the service itself is trusted, and only over HTTPS', () => {
  const fal = vectorizerOf('fal')
  expect(trustedDrawingURL(fal, 'https://FAL.media/1.svg').hostname).toBe('fal.media')
  for (const address of ['http://fal.media/1.svg', 'https://notfal.media/1', FROM.recraft]) {
    expect(() => trustedDrawingURL(fal, address)).toThrow('untrusted')
  }
})

test('keys follow the choice to remember secrets in the browser', () => {
  const kept = appCredentialRefs().map(credentialKey)
  expect(kept).toContain('v1:vectorize-recraft:default:api-key')
  expect(kept).toContain('v1:vectorize-fal:default:api-key')
})
