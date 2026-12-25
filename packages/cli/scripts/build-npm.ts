/**
 * Bundles the CLI into one npm package that runs on Node 20 or later, published by
 * `.github/workflows/cli.yml` for each release. The workspace packages it uses are bundled in,
 * so installing it needs no `@kalka/*` package. Two stay dependencies, as their files are read
 * from their own folder: CanvasKit, for its WebAssembly, and Tailwind, for its stylesheets. The
 * fonts Kalka comes with are copied beside the bundle. Pass a folder to build there instead.
 */
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as v from 'valibot'

/** The CLI's name on npm, scoped as npm refuses `kalka` and `kalka-cli` as too close to others. */
export const CLI_NPM_PACKAGE = '@kalka-design/cli'

const cli = join(dirname(fileURLToPath(import.meta.url)), '..')
const root = join(cli, '..', '..')
const core = join(root, 'packages', 'core')
const outdir = process.argv[2] ? resolve(process.argv[2]) : join(cli, 'dist-npm')

async function readManifest<T extends v.GenericSchema>(folder: string, schema: T) {
  const text = await readFile(join(folder, 'package.json'), 'utf8')
  return v.parse(v.pipe(v.string(), v.parseJson(), schema), text)
}

const manifest = await readManifest(
  cli,
  v.object({ version: v.string(), dependencies: v.object({ 'canvaskit-wasm': v.string() }) })
)
const domCSS = await readManifest(
  join(root, 'packages', 'dom-css'),
  v.object({ dependencies: v.object({ tailwindcss: v.string() }) })
)

const cssTreeDist: Bun.BunPlugin = {
  // css-tree reads its syntax data with `require` at run time; its prebuilt file inlines it.
  name: 'css-tree-dist',
  setup(build) {
    build.onResolve({ filter: /^css-tree$/ }, (args) => ({
      path: Bun.resolveSync('css-tree/dist/csstree.esm.js', dirname(args.importer))
    }))
  }
}

await rm(outdir, { recursive: true, force: true })
const result = await Bun.build({
  entrypoints: [join(cli, 'src', 'index.ts')],
  outdir: join(outdir, 'dist'),
  target: 'node',
  format: 'esm',
  splitting: true,
  minify: true,
  external: ['canvaskit-wasm', 'tailwindcss'],
  plugins: [cssTreeDist]
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

// Core finds its fonts beside its own manifest, which is not there once bundled: they are copied
// beside the package's, one folder above every chunk.
const CORE_MANIFEST = 'import.meta.resolve("@kalka/core/package.json")'
let rewritten = 0
for (const { path } of result.outputs) {
  const code = await readFile(path, 'utf8')
  if (!code.includes(CORE_MANIFEST)) continue
  const own = 'new URL("../package.json",import.meta.url)'
  await writeFile(path, code.replaceAll(CORE_MANIFEST, () => own))
  rewritten++
}
if (rewritten === 0) throw new Error('The bundle no longer asks for the fonts of @kalka/core')

await mkdir(join(outdir, 'bin'), { recursive: true })
await writeFile(
  join(outdir, 'bin', 'kalka.js'),
  "#!/usr/bin/env node\nimport '../dist/index.js'\n",
  {
    mode: 0o755
  }
)
await writeFile(
  join(outdir, 'package.json'),
  `${JSON.stringify(
    {
      name: CLI_NPM_PACKAGE,
      version: manifest.version,
      description:
        'Command line for Kalka: inspect, convert, export, lint and script .fig files and Kalka folders.',
      license: 'MIT',
      homepage: 'https://kalka.design',
      repository: {
        type: 'git',
        url: 'git+https://github.com/leyscore/kalka.git',
        directory: 'packages/cli'
      },
      bugs: 'https://github.com/leyscore/kalka/issues',
      keywords: ['kalka', 'design', 'figma', 'fig', 'html', 'css', 'cli'],
      type: 'module',
      bin: { kalka: './bin/kalka.js' },
      files: ['assets', 'bin', 'dist'],
      engines: { node: '>=20' },
      dependencies: { ...manifest.dependencies, ...domCSS.dependencies }
    },
    null,
    2
  )}\n`
)
await cp(join(core, 'assets'), join(outdir, 'assets'), { recursive: true })
await copyFile(join(cli, 'npm', 'README.md'), join(outdir, 'README.md'))
await copyFile(join(root, 'LICENSE'), join(outdir, 'LICENSE'))
process.stdout.write(`CLI bundled into ${outdir} as ${CLI_NPM_PACKAGE}@${manifest.version}\n`)
