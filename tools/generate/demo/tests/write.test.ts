import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import path from 'node:path'

import { readFigFile } from '@kalka/core/io'
import { populateAllFigPages } from '@kalka/core/io/formats/fig'
import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'
import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

// Chromium lays the fixture out in the render host of the desktop app, once it is built. It
// needs a display on Linux.
const root = await resolveWorkspaceRoot(import.meta.dir)
const hasHost =
  existsSync(path.join(root, 'electron/dist/render-host.js')) &&
  (process.platform !== 'linux' || Boolean(process.env.DISPLAY))

test.skipIf(!hasHost)(
  'the fixture has the layout of the browser',
  () =>
    inScratchFolder({}, async (folder) => {
      const file = path.join(folder, 'fixture.fig')
      const script = path.join(import.meta.dir, '../src/write.ts')
      const { exitCode } = Bun.spawnSync([process.execPath, script, file])
      expect(exitCode).toBe(0)
      const graph = await readFigFile(new File([await Bun.file(file).bytes()], 'fixture.fig'))
      populateAllFigPages(graph)

      const stack = [...graph.getAllNodes()].find((layer) => layer.name === 'Announcement system')
      const children = stack ? graph.getChildren(stack.id) : []
      expect(children.length).toBeGreaterThan(1)
      let bottom = 0
      for (const child of children) {
        expect(child.y).toBeGreaterThan(bottom)
        bottom = child.y + child.height
      }
      expect(stack?.height).toBeGreaterThanOrEqual(bottom)
    }),
  60_000
)
