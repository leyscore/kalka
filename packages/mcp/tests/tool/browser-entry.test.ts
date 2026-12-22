import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'

const ENTRY = fileURLToPath(new URL('../../src/tool/index.ts', import.meta.url))

// The app loads @kalka/mcp/tools in the browser. A build that drops unused code hides a Node
// module behind it, but the development server does not, and the app then fails to start.
test('@kalka/mcp/tools reaches no Node module', async () => {
  const reached: string[] = []
  const build = await Bun.build({
    entrypoints: [ENTRY],
    target: 'browser',
    packages: 'external',
    plugins: [
      {
        name: 'node-modules-reached',
        setup({ onResolve }) {
          onResolve({ filter: /^node:/ }, ({ path, importer }) => {
            reached.push(`${path} from ${importer.split('/src/')[1]}`)
            return { path, external: true }
          })
        }
      }
    ]
  })
  expect(build.success).toBe(true)
  expect(reached).toEqual([])
})
