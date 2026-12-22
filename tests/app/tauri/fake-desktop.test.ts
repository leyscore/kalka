import { expect, test } from 'bun:test'

import { isTauri } from '@/app/tauri/env'

import { fakeDesktop } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks, installTauriMockWindow } from '#tests/helpers/tauri/mocks'

test('a page drawn after the desktop shell is gone runs in a browser', async () => {
  await fakeDesktop({})
  expect(isTauri()).toBe(true)
  await clearTauriMocks()
  installTauriMockWindow()
  expect(isTauri()).toBe(false)
  expect(window).not.toHaveProperty('__TAURI_EVENT_PLUGIN_INTERNALS__')
  await clearTauriMocks()
})
