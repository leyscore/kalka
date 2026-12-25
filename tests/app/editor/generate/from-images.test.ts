import { afterEach, expect, test } from 'bun:test'

import * as v from 'valibot'

import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import { imageModels } from '@/app/editor/generate/image-models'
import { modelFromImages, startsFromImages } from '@/app/editor/generate/models'
import { generationRequest } from '@/app/editor/generate/paid'
import { paymentsFor } from '@/app/editor/generate/payers'

const IMAGE = 'data:image/jpeg;base64,AA=='
const MASK = 'data:image/png;base64,BB=='
const Asked = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    prompt: v.string(),
    image_urls: v.optional(v.array(v.string())),
    mask_url: v.optional(v.string()),
    input_references: v.optional(v.array(v.object({ image_url: v.object({ url: v.string() }) })))
  })
)

afterEach(() => {
  kalkaCloudAI.value = null
  imageModels.id.value = 'nano-banana-3'
})

const OFFERS = imageModels.models.flatMap(({ name, offers }) =>
  offers
    .filter(({ fromImages }) => fromImages)
    .map((offer) => [name, offer.service, offer] as const)
)

test.each(OFFERS)(
  '%s starts from images at %s, and is told where to change them',
  (_, __, offer) => {
    const read = (sources: Parameters<typeof generationRequest>[3]) =>
      v.parse(Asked, generationRequest(offer, 'a lamp', '1:1', sources).body)
    const sent = ({ image_urls: urls, input_references: references }: ReturnType<typeof read>) =>
      urls ?? references?.map(({ image_url: { url } }) => url)

    const plain = read({ images: [IMAGE] })
    expect([plain.prompt, sent(plain)]).toEqual(['a lamp', [IMAGE]])
    const masked = read({ images: [IMAGE], mask: MASK })
    if (masked.mask_url) {
      expect([masked.mask_url, masked.prompt, sent(masked)]).toEqual([MASK, 'a lamp', [IMAGE]])
    } else {
      expect(masked.prompt).toContain('mask')
      expect(sent(masked)).toEqual([IMAGE, MASK])
    }
  }
)

test('a model that only takes words gives way to one that starts from images', () => {
  imageModels.id.value = 'recraft-v4.1'
  expect(startsFromImages(imageModels.model.value)).toBe(false)
  expect(modelFromImages(imageModels).id).toBe('nano-banana-3')
  // The choice is still there for words alone.
  expect(imageModels.id.value).toBe('recraft-v4.1')
  imageModels.id.value = 'seedream-5.5'
  expect(modelFromImages(imageModels).id).toBe('seedream-5.5')
})

test('credits pay for it only through a Cloud that passes images on', () => {
  const [banana] = imageModels.models
  const payers = (references?: boolean) => {
    const images = { models: ['google/gemini-nano-banana-3'], markup: 1.5, references }
    kalkaCloudAI.value = { origin: 'https://cloud.test', workspaceId: 'w1', models: [], images }
    return paymentsFor(banana, true).map(({ payer }) => payer)
  }
  expect(payers()).toEqual(['openrouter', 'fal'])
  expect(payers(true)).toEqual(['kalka', 'openrouter', 'fal'])
})
