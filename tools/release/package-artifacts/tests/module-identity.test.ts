import { expect, test } from 'bun:test'
import { mkdir, symlink } from 'node:fs/promises'
import path from 'node:path'

import { run } from '#package-artifacts/command'
import { inScratchFolder } from '#package-artifacts/scratch'

/** Numbers its instances, so that a second copy of the module starts counting again. */
const COUNTER = 'let count = 0; export class Graph { id = ++count }'

const paths = (map: Record<string, string[]>) => ({ compilerOptions: { paths: map } })

function files(conditions: Record<string, string>) {
  return {
    'tsconfig.json': paths({ '@fixture/graph': ['./packages/graph/src/index.ts'] }),
    'main.ts': `
      import { Graph } from '@fixture/graph'
      import { Graph as ThroughUser } from './packages/user/index.ts'
      console.log(new Graph().id, new ThroughUser().id)
    `,
    'packages/user/tsconfig.json': paths({ '#user/*': ['./src/*'] }),
    'packages/user/index.ts': "export { Graph } from '@fixture/graph'",
    'packages/graph/src/index.ts': COUNTER,
    'packages/graph/dist/index.js': COUNTER,
    'packages/graph/package.json': {
      name: '@fixture/graph',
      type: 'module',
      exports: { '.': conditions }
    }
  }
}

/**
 * The root tsconfig sends an import to a package's source, but a package with its own tsconfig
 * goes through the manifest. Kalka's packages therefore export their source to Bun: without it,
 * a script loads the same package twice.
 */
test.each([
  ['twice without a source export', { import: './dist/index.js' }, '1 1\n'],
  ['once with one', { bun: './src/index.ts', import: './dist/index.js' }, '1 2\n']
])('Bun loads a package %s', async (_case, conditions, printed) => {
  await inScratchFolder(files(conditions), async (root) => {
    await mkdir(path.join(root, 'node_modules/@fixture'), { recursive: true })
    await symlink('../../packages/graph', path.join(root, 'node_modules/@fixture/graph'))
    const { stdout } = await run([process.execPath, 'main.ts'], { cwd: root, timeoutMs: 10_000 })
    expect(stdout).toBe(printed)
  })
})
