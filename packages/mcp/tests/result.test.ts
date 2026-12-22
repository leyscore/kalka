import { describe, expect, test } from 'bun:test'

import { MAX_RESULT_BYTES, ok } from '../src/result'
import { fileResult } from '../src/tool/response'

test('a result too large to send is an error that names the tool', () => {
  const { isError, content } = ok({ payload: 'x'.repeat(MAX_RESULT_BYTES) }, 'large_tool')
  expect(isError).toBe(true)
  expect(content).toHaveLength(1)
  expect(content[0]).toMatchObject({ type: 'text' })
  expect(JSON.stringify(content[0])).toMatch(/error.*large_tool.*too large/)
})

describe('image results with several images', () => {
  const file = {
    base64: 'AAAA',
    mimeType: 'image/png',
    images: [{ base64: 'BBBB', mimeType: 'image/webp' }],
    note: 'Two pictures'
  }

  test('inlines every image, then the metadata without their bytes', () => {
    expect(fileResult('ask_user', file, null, 'inline')).toEqual({
      content: [
        { type: 'image', data: 'AAAA', mimeType: 'image/png' },
        { type: 'image', data: 'BBBB', mimeType: 'image/webp' },
        { type: 'text', text: JSON.stringify({ mimeType: 'image/png', note: 'Two pictures' }) }
      ]
    })
  })

  test('ignores further entries that are not images', () => {
    const result = fileResult(
      'ask_user',
      { ...file, images: [{ base64: 'CCCC', mimeType: 'application/pdf' }, 'nope'] },
      null,
      'inline'
    )
    expect(result.content.filter((part) => part.type === 'image')).toHaveLength(1)
  })
})
