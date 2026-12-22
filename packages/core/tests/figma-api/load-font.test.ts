import { expect, spyOn, test } from 'bun:test'

import { fontManager } from '@kalka/core/text'

import { Script } from './helpers/script'

test('loadFontAsync asks for the font, and resolves even when there is none', async () => {
  using load = spyOn(fontManager, 'loadFont')
  load.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('not found'))
  const figma = new Script()
  await figma.loadFontAsync({ family: 'Inter', style: 'Bold' })
  await figma.loadFontAsync({ family: 'Missing', style: 'Regular' })
  const asked = load.mock.calls.map(([family, style]) => `${family} ${style}`)
  expect(asked).toEqual(['Inter Bold', 'Missing Regular'])
})
