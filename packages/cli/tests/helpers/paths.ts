import { join, resolve } from 'node:path'

/** The CLI as it starts from its sources. */
export const CLI_ENTRY = Bun.resolveSync('#cli/index.ts', import.meta.dir)

const REPOSITORY = resolve(CLI_ENTRY, '../../../..')

/** Files that every package tests with. */
export const FIXTURES = join(REPOSITORY, 'tests/fixtures')

/** Draws and lays out in Chromium for the CLI, once the desktop app is built. */
export const RENDER_HOST = join(REPOSITORY, 'electron/dist/render-host.js')
