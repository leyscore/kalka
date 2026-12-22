import { afterEach, expect, test } from 'bun:test'

import { ensureTauriParentDirectory } from '@/app/automation/bridge/file-handlers'

import { fakeDesktop } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

test.each([
  ['/work/new/folder', '/work/new/folder/a.fig'],
  // The system knows where a Windows folder ends, whatever its alphabet.
  ['C:\\Работа\\Новая', 'C:\\Работа\\Новая\\макет.fig']
])('the folder %s is made for a file an agent saves in it', async (folder, file) => {
  const desktop = await fakeDesktop({ 'plugin:path|dirname': folder, 'plugin:fs|mkdir': null })
  await ensureTauriParentDirectory(file)
  expect(desktop.calls).toEqual([
    { command: 'plugin:path|dirname', args: { path: file } },
    { command: 'plugin:fs|mkdir', args: { path: folder, options: { recursive: true } } }
  ])
})
