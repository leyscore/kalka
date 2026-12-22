import { afterEach, expect, test } from 'bun:test'

import { desktopDevice } from '@/app/editor/clipboard/system/desktop'

import { layersHTML, payloadOf } from '#tests/helpers/clipboard'
import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

test.each([
  ['Hi', { html: '', text: 'Hi' }],
  [layersHTML('CARD'), { html: layersHTML('CARD'), text: layersHTML('CARD') }]
])('reads text, which may be the code of layers: %s', async (held, contents) => {
  await mockTauriIPC(() => held)
  expect(await desktopDevice.read()).toEqual(contents)
})

test('cannot always be read', async () => {
  await mockTauriIPC(() => Promise.reject(new Error('Clipboard is busy')))
  expect(await desktopDevice.read()).toBeNull()
})

test('writes layers with their text, or the text alone', async () => {
  const written: [command: string, args: unknown][] = []
  await mockTauriIPC((command, args) => {
    written.push([command, args])
    return null
  })
  expect(await desktopDevice.write(Promise.resolve(payloadOf('<b>Hi</b>', 'Hi')))).toBe(true)
  expect(await desktopDevice.write(Promise.resolve(payloadOf('', 'Hi')))).toBe(true)
  expect(await desktopDevice.write(Promise.resolve(payloadOf('')))).toBe(false)
  expect(written).toMatchObject([
    ['plugin:clipboard-manager|write_html', { html: '<b>Hi</b>', altText: 'Hi' }],
    ['plugin:clipboard-manager|write_text', { text: 'Hi' }]
  ])
})
