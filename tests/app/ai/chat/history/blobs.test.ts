import { expect, test } from 'bun:test'

import { fromStorableBlobs, toStorableBlobs } from '@/app/ai/chat/history/blobs'

/** Pictures at the depths a conversation holds them: in an attachment, and in a tool's change. */
function conversation() {
  return {
    title: 'Hero',
    attachment: { id: 'image', preview: new Blob(['a picture'], { type: 'image/png' }) },
    changes: [{ images: { before: new Blob(['as it was']), after: null } }]
  }
}

test('what is stored holds bytes where the pictures were, which private Safari windows can keep', async () => {
  const stored = await toStorableBlobs(conversation())

  const bytes = expect.any(ArrayBuffer)
  expect(stored).toEqual({
    title: 'Hero',
    attachment: { id: 'image', preview: { storedBlob: true, type: 'image/png', bytes } },
    changes: [
      { images: { before: { storedBlob: true, type: expect.any(String), bytes }, after: null } }
    ]
  })
})

test('the pictures come back as they were, and the rest is untouched', async () => {
  const restored = fromStorableBlobs(await toStorableBlobs(conversation()))

  const { title, attachment, changes } = restored as ReturnType<typeof conversation>
  expect(title).toBe('Hero')
  expect(attachment.id).toBe('image')
  expect(attachment.preview.type).toBe('image/png')
  expect(await attachment.preview.text()).toBe('a picture')
  const [{ images }] = changes
  expect(images.after).toBeNull()
  expect(await images.before.text()).toBe('as it was')
})

test('a picture stored as a Blob by an older version is still read', () => {
  const picture = new Blob(['old'])
  expect(fromStorableBlobs({ preview: picture })).toEqual({ preview: picture })
})
