import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  analyzeAttachedImages,
  designMessageWithImageFindings,
  type ImageAnalysisDependencies
} from '@/app/ai/attachment/image/analyze'
import {
  prepareImageAttachment,
  validateImageAttachmentFile
} from '@/app/ai/attachment/image/prepare'
import type { EditorStore } from '@/app/editor/session/create'

import { connectionTo, savedModel } from '#tests/helpers/ai/model-settings'
import { asDouble } from '#tests/helpers/doubles'

const file = (type: string, bytes = 1) =>
  new File([new Uint8Array(bytes)], 'picture', { type: `image/${type}` })

describe('a picture attached to a message', () => {
  test('is of a kind that models read, and not too large', () => {
    const limit = 20 * 1024 * 1024
    expect(validateImageAttachmentFile(file('png', limit))).toBeNull()
    expect(validateImageAttachmentFile(file('png', limit + 1))).toContain('20 MB')
    expect(validateImageAttachmentFile(file('gif'))).toContain('PNG, JPEG, or WebP')
  })

  test('is refused in words where pictures cannot be read', async () => {
    await expect(prepareImageAttachment(file('png'))).rejects.toThrow(
      'Image attachments are unavailable in this environment.'
    )
  })
})

test('the Vision model gets the pictures and the selection, and answers in few words', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('FRAME', page, { width: 2560, height: 1600 })
  const drawn = new Uint8Array([0])
  const store = asDouble<EditorStore>({
    graph,
    state: { currentPageId: page, selectedIds: new Set([card.id]) },
    renderExportImage: async () => drawn
  })
  const pictures = [1, 2].map((byte) => ({
    data: new Uint8Array([byte]),
    blob: new Blob(),
    mediaType: 'image/png' as const,
    originalSize: { x: 1600, y: 900 }
  }))
  const requests: Parameters<ImageAnalysisDependencies['inspect']>[0][] = []
  const vision = asDouble<ImageAnalysisDependencies>({
    createRuntime: async () => ({
      kind: 'direct',
      model: 'vision',
      role: {
        connection: connectionTo('openrouter'),
        profile: savedModel('vision', 'openrouter', { maxOutputTokens: 8000, thinkingLevel: 'low' })
      }
    }),
    inspect: async (request: (typeof requests)[number]) => {
      requests.push(request)
      return { text: 'A tight grid.' }
    }
  })

  expect(await analyzeAttachedImages(store, 'Match it', pictures, vision)).toBe('A tight grid.')
  expect(requests).toMatchObject([
    {
      maxOutputTokens: 1200,
      providerOptions: { openrouter: { reasoning: { effort: 'low' } } },
      messages: [
        {
          content: [
            { type: 'text' },
            ...[...pictures.map(({ data }) => data), drawn].map((data) => ({ type: 'file', data }))
          ]
        }
      ]
    }
  ])
})

test('the design model gets what was asked and what was seen, not the pictures', () => {
  const names = ['front.png', 'back.png']
  const message = designMessageWithImageFindings('Match it', names, 'A tight grid.')
  for (const part of ['Match it', ...names, 'A tight grid.']) expect(message).toContain(part)
})
