// Bundles the hosted agent engine for the Worker: `bun build-hosted.ts <entry> <out>`.
// Bun reads the packages' sources (their `bun` export condition), so they need no build first.
// Kalka's prompt sources import Markdown as text (`?raw`), which this plugin provides.
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const [entry, out] = process.argv.slice(2)
if (!entry || !out) throw new Error('Usage: bun build-hosted.ts <entry> <out>')

const raw: Bun.BunPlugin = {
  name: 'raw',
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, (args) => ({
      path: resolve(dirname(args.importer), args.path.replace(/\?raw$/, '')),
      namespace: 'raw'
    }))
    build.onLoad({ filter: /.*/, namespace: 'raw' }, (args) => ({
      contents: `export default ${JSON.stringify(readFileSync(args.path, 'utf8'))}`,
      loader: 'js'
    }))
  }
}

// Packages that publish their build only: read their sources instead, as the repository's own
// tooling does, so the engine needs no `bun run build:packages` first.
const packagesDir = resolve(dirname(entry), '..', '..', '..')
const sources: Bun.BunPlugin = {
  name: 'sources',
  setup(build) {
    build.onResolve({ filter: /^@kalka\/(core|pen)(\/.*)?$/ }, (args) => {
      const [, name, sub = ''] = /^@kalka\/([^/]+)(?:\/(.*))?$/.exec(args.path) ?? []
      const base = join(packagesDir, name ?? '', 'src', sub || 'index')
      const path = [`${base}.ts`, join(base, 'index.ts')].find((candidate) => existsSync(candidate))
      return path ? { path } : undefined
    })
  }
}

// Packages whose "browser" build is a global script without exports: the engine takes their
// CommonJS entry instead, which works the same on Workers.
const require = createRequire(resolve(packagesDir, 'dom-css', 'package.json'))
const mainEntry: Bun.BunPlugin = {
  name: 'main-entry',
  setup(build) {
    build.onResolve({ filter: /^@acemir\/cssom$/ }, (args) => ({ path: require.resolve(args.path) }))
  }
}

// Node built-ins become an empty module: the engine reaches them only on paths a server does not
// take (bundled font files, Tailwind's compiler), and the Worker runs without nodejs_compat.
const nodeStub: Bun.BunPlugin = {
  name: 'node-stub',
  setup(build) {
    build.onResolve({ filter: /^node:/ }, (args) => ({ path: args.path, namespace: 'node-stub' }))
    build.onLoad({ filter: /.*/, namespace: 'node-stub' }, () => ({
      contents: 'export default {}',
      loader: 'js'
    }))
  }
}

const result = await Bun.build({
  entrypoints: [entry],
  target: 'browser',
  format: 'esm',
  minify: true,
  conditions: ['bun', 'workerd', 'worker', 'browser'],
  plugins: [sources, mainEntry, raw, nodeStub]
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
const [output] = result.outputs
if (!output) throw new Error('The engine build produced nothing')
await Bun.write(out, output)
console.log(`[kalka] Hosted engine: ${Math.round(output.size / 1024)} KB`)
