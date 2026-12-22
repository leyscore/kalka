import { expect, test } from 'bun:test'
import { realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { createDevServerOptions } from '#vite-config/server'
import { createServer } from 'vite'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

/** How long the watcher may take to notice something, in milliseconds. */
const PATIENCE = 5000

async function eventually(what: string, holds: () => boolean | Promise<boolean>): Promise<void> {
  const giveUp = performance.now() + PATIENCE
  while (!(await holds())) {
    if (performance.now() > giveUp) throw new Error(`Still not so: ${what}`)
    await Bun.sleep(10)
  }
}

const CHECKOUTS = {
  '.worktrees/active/src/entry.ts': 'export const version = 1\n',
  '.worktrees/active/.worktrees/other/src/entry.ts': 'export const nested = true\n'
}

test(
  'a server run from a worktree follows its own sources, not the checkouts inside it',
  () =>
    inScratchFolder(CHECKOUTS, async (scratch) => {
      const root = path.join(await realpath(scratch), '.worktrees/active')
      const entry = path.join(root, 'src/entry.ts')
      await using server = {
        vite: await createServer({
          configFile: false,
          root,
          logLevel: 'silent',
          server: { ...createDevServerOptions(undefined, root), port: 0 },
          optimizeDeps: { noDiscovery: true }
        }),
        [Symbol.asyncDispose]() {
          return this.vite.close()
        }
      }
      const { vite } = server
      await vite.listen()
      const serves = async (code: string) =>
        (await vite.transformRequest('/src/entry.ts'))?.code.includes(code) ?? false
      const watched = (folder: string) => vite.watcher.getWatched()[path.join(root, folder)]

      expect(await serves('version = 1')).toBe(true)
      await eventually('the entry is watched', () => watched('src')?.includes('entry.ts') ?? false)

      const changes: string[] = []
      vite.watcher.on('change', (file) => changes.push(file))
      await writeFile(entry, 'export const version = 2\n')
      // The cached transform goes stale only once Vite has handled the change.
      await eventually('the new entry is served', () => serves('version = 2'))

      expect(changes).toContain(entry)
      expect(watched('.worktrees/other/src')).toBeUndefined()
    }),
  3 * PATIENCE
)
