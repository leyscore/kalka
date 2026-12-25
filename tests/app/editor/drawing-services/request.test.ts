import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { answeredDrawing, trustedDrawingURL } from '@/app/editor/drawing-services/drawing'
import {
  DrawingKeyError,
  requestDrawing,
  requestPicture
} from '@/app/editor/drawing-services/request'
import {
  DRAWING_SERVICE_IDS,
  drawingServiceOf,
  type DrawingServiceID
} from '@/app/editor/drawing-services/services'
import { generationRequest } from '@/app/editor/generate/generate'
import { imageModels } from '@/app/editor/generate/image-models'
import { svgModels } from '@/app/editor/generate/svg-models'
import { vectorizeRequest } from '@/app/editor/vectorize/services'
import { appCredentialRefs } from '@/app/settings/credentials/persistence'
import { credentialKey } from '@/app/settings/credentials/reference'

import { fetchStub } from '#tests/helpers/fetch'

const PNG = new Uint8Array([137, 80, 78, 71])
const DRAWING = '<svg xmlns="http://www.w3.org/2000/svg"/>'
const FROM: Record<DrawingServiceID, string> = {
  recraft: 'https://cdn.recraft.ai/1.svg',
  fal: 'https://v3.fal.media/1.svg',
  quiver: 'https://cdn.quiver.ai/1.svg'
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

const draw = async (id: DrawingServiceID, png = PNG) =>
  requestDrawing(drawingServiceOf(id), vectorizeRequest(id, png), 'my-key')

describe('having a picture drawn again', () => {
  test.each([...DRAWING_SERVICE_IDS])('%s gets the picture and gives a drawing', async (id) => {
    answers = [Response.json({ image: { url: FROM[id] } }), from(FROM[id], DRAWING)]
    expect(await draw(id)).toBe(DRAWING)
    expect(requests.map(({ url }) => url)).toEqual([vectorizeRequest(id, PNG).endpoint, FROM[id]])
    const [asked, download] = requests
    expect(asked.headers.get('authorization')).toEndWith(' my-key')
    expect(download.headers.get('authorization')).toBeNull()
    expect(requests.map(({ redirect }) => redirect)).toEqual(['error', 'error'])
  })

  test('each service takes the picture its own way', async () => {
    answers = [Response.json({}), Response.json({}), Response.json({ data: [{ svg: DRAWING }] })]
    await expect(draw('recraft')).rejects.toThrow('Recraft returned no SVG')
    await expect(draw('fal')).rejects.toThrow('fal.ai returned no SVG')
    const file = (await requests[0].formData()).get('file')
    if (!(file instanceof File)) throw new Error('No file was sent')
    expect([file.name, file.type]).toEqual(['image.png', 'image/png'])
    expect(await file.bytes()).toEqual(PNG)
    expect(await requests[1].json()).toEqual({ image_url: 'data:image/png;base64,iVBORw==' })
    expect(await draw('quiver')).toBe(DRAWING)
    expect(await requests[2].json()).toEqual({ model: 'arrow-2.5', image: { base64: 'iVBORw==' } })
  })

  test('a refused key is told apart from any other refusal', async () => {
    answers = [new Response('', { status: 401 }), new Response(' No credit left ', { status: 402 })]
    answers.push(Response.json({ code: 'no_credit', message: 'Top up first' }, { status: 402 }))
    await expect(draw('fal')).rejects.toBeInstanceOf(DrawingKeyError)
    await expect(draw('fal')).rejects.toThrow('Request refused (402): No credit left')
    await expect(draw('quiver')).rejects.toThrow('(402): Top up first')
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

const MODELS = [...svgModels.models, ...imageModels.models]

describe('having words drawn', () => {
  test.each(MODELS.map((model) => [model.name, model] as const))(
    '%s is asked by its own service',
    async (_, model) => {
      const picture = FROM[model.service]
      answers = [Response.json({ data: [{ url: picture }] }), from(picture, 'drawn')]
      const request = generationRequest(model, 'a paper boat', '16:9')
      const service = drawingServiceOf(model.service)
      const drawn = await requestPicture(service, request, 'my-key', 'image')
      expect(new TextDecoder().decode(drawn)).toBe('drawn')
      expect(requests.map(({ url }) => url)).toEqual([model.endpoint, picture])
      expect(await requests[0].json()).toMatchObject({ prompt: 'a paper boat' })
    }
  )

  test('two models of one service are told apart', () => {
    const asked = MODELS.map((model) => {
      const { endpoint, body } = generationRequest(model, 'a boat', '1:1')
      return `${endpoint} ${String(body)}`
    })
    expect(new Set(asked).size).toBe(MODELS.length)
  })

  test('every image model is told the shape, by its name or in pixels', () => {
    for (const model of imageModels.models) {
      const wide = String(generationRequest(model, 'a boat', '16:9').body)
      expect(wide).toMatch(/"16:9"|"width":1536,"height":864/)
    }
  })

  test('an answer without an image says so', async () => {
    answers = [Response.json({ images: [] })]
    const request = generationRequest(imageModels.models[0], 'a boat', '1:1')
    const asking = requestPicture(drawingServiceOf('fal'), request, 'my-key', 'image')
    await expect(asking).rejects.toThrow('fal.ai returned no image')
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
    expect(answeredDrawing(answer)).toEqual(file)
  }
  for (const answer of [null, [file], 'text', { url: '' }, { image: 'text' }]) {
    expect(answeredDrawing(answer)).toBeNull()
  }
})

test('only the service itself is trusted, and only over HTTPS', () => {
  const fal = drawingServiceOf('fal')
  expect(trustedDrawingURL(fal, 'https://FAL.media/1.svg').hostname).toBe('fal.media')
  for (const address of ['http://fal.media/1.svg', 'https://notfal.media/1', FROM.recraft]) {
    expect(() => trustedDrawingURL(fal, address)).toThrow('untrusted')
  }
})

test('keys follow the choice to remember secrets in the browser', () => {
  const kept = appCredentialRefs().map(credentialKey)
  expect(kept).toContain('v1:vectorize-recraft:default:api-key')
  expect(kept).toContain('v1:vectorize-fal:default:api-key')
  expect(kept).toContain('v1:vectorize-quiver:default:api-key')
})
