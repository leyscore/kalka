/**
 * Bundles the MCP server into the desktop app, so Kalka can start it without a separate install.
 * Electron runs it as Node (`ELECTRON_RUN_AS_NODE`), from `dist/mcp`. The stdio bridge is also
 * packed as `dist/mcp/kalka.mcpb`, which Claude Desktop installs as an extension.
 */
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as v from 'valibot'

import { packMCPBundle } from './mcp-bundle'
import {
  MCP_HTTP_NPM_ENTRY,
  MCP_NPM_ENTRY,
  mcpHTTPNpmManifest,
  mcpNpmManifest,
  mcpRegistryServer
} from './mcp-publish'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const outdir = join(root, 'electron', 'dist', 'mcp')

await rm(outdir, { recursive: true, force: true })

const cssTreeDist: Bun.BunPlugin = {
  // css-tree reads its syntax data with `require` at run time; its prebuilt file inlines it.
  name: 'css-tree-dist',
  setup(build) {
    build.onResolve({ filter: /^css-tree$/ }, (args) => ({
      path: Bun.resolveSync('css-tree/dist/csstree.esm.js', dirname(args.importer))
    }))
  }
}

function fail(logs: Bun.BuildOutput['logs']): never {
  for (const log of logs) console.error(log)
  process.exit(1)
}

const result = await Bun.build({
  entrypoints: [join(root, 'packages/mcp/src/index.ts'), join(root, 'packages/mcp/src/stdio.ts')],
  outdir,
  target: 'node',
  format: 'esm',
  splitting: true,
  minify: true,
  plugins: [cssTreeDist]
})
if (!result.success) fail(result.logs)

/** What runs outside the app is one file with nothing to resolve. */
async function oneFile(entry: string) {
  const built = await Bun.build({
    entrypoints: [join(root, 'packages/mcp/src', entry)],
    target: 'node',
    format: 'esm',
    minify: true,
    plugins: [cssTreeDist]
  })
  if (!built.success) fail(built.logs)
  return new Uint8Array(await built.outputs[0].arrayBuffer())
}
const app = v.parse(
  v.pipe(v.string(), v.parseJson(), v.object({ version: v.string(), description: v.string() })),
  await readFile(join(root, 'electron', 'package.json'), 'utf8')
)
const server = await oneFile('stdio.ts')
const bundle = packMCPBundle({
  ...app,
  server,
  icon: new Uint8Array(await readFile(join(root, 'electron', 'build', 'icon.png')))
})
await writeFile(join(outdir, 'kalka.mcpb'), bundle)

// The same bridge and the server as npm packages, and the registry entry for this release, all
// published by .github/workflows/mcp.yml; the app itself uses none of them.
async function writeNpmPackage(
  folder: string,
  {
    entry,
    code,
    manifest,
    readme
  }: { entry: string; code: Uint8Array; manifest: unknown; readme: string }
) {
  const npmdir = join(outdir, folder)
  await mkdir(join(npmdir, dirname(entry)), { recursive: true })
  await writeFile(join(npmdir, entry), code, { mode: 0o755 })
  await writeFile(join(npmdir, 'package.json'), json(manifest))
  await copyFile(join(root, 'electron', 'scripts', 'mcp-npm', readme), join(npmdir, 'README.md'))
  await copyFile(join(root, 'LICENSE'), join(npmdir, 'LICENSE'))
}
await writeNpmPackage('npm', {
  entry: MCP_NPM_ENTRY,
  code: server,
  manifest: mcpNpmManifest(app.version),
  readme: 'README.md'
})
await writeNpmPackage('npm-http', {
  entry: MCP_HTTP_NPM_ENTRY,
  code: await oneFile('index.ts'),
  manifest: mcpHTTPNpmManifest(app.version),
  readme: 'http.md'
})
const bundleSha256 = new Bun.CryptoHasher('sha256').update(bundle).digest('hex')
await writeFile(
  join(outdir, 'server.json'),
  json(mcpRegistryServer({ version: app.version, bundleSha256 }))
)
console.log(`MCP server bundled into ${outdir}`)

function json(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`
}
