import { expect, test } from 'bun:test'
import path from 'node:path'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

import { nativeMenuFiles } from '../src/menu.ts'

const ROOT = await resolveWorkspaceRoot(import.meta.dir)

test('writes the menu bar and the application menu', () => {
  expect([...nativeMenuFiles().keys()]).toEqual([
    'electron/generated/menu.json',
    'electron/generated/app-menu.json'
  ])
})

test.each([...nativeMenuFiles()])('%s follows the menu schema', async (file, content) => {
  expect(await Bun.file(path.join(ROOT, file)).text(), 'run bun run generate:tauri-menu').toBe(
    content
  )
})
