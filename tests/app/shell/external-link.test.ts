import { afterEach, expect, test } from 'bun:test'

import { openExternalLink } from '@/app/shell/ui'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

const LINK = 'https://example.com/docs?page=2#keys'
const opened: unknown[] = []
afterEach(async () => {
  opened.length = 0
  await clearTauriMocks()
  Reflect.deleteProperty(globalThis, 'window')
})

test('a link opens in a new tab on the web', async () => {
  Object.assign(globalThis, { window: { open: (...how: unknown[]) => void opened.push(how) } })
  await openExternalLink(LINK)
  expect(opened).toEqual([[LINK, '_blank']])
})

test('a link opens in the browser of the system from the desktop app', async () => {
  await mockTauriIPC((command, args) => void opened.push([command, args]))
  await openExternalLink(LINK)
  expect(opened).toEqual([['plugin:opener|open_url', { url: LINK, with: undefined }]])
})
