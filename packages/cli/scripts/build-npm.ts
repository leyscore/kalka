/**
 * Bundles the CLI into one npm package that runs on Node 20 or later, published by
 * `.github/workflows/cli.yml` for each release. The workspace packages it uses are bundled in,
 * so installing it needs no `@kalka/*` package; only CanvasKit, which loads its WebAssembly from
 * its own folder, stays a dependency.
 */
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as v from 'valibot'

/** The name the CLI is published under: `npx kalka`, `npm install -g kalka`. */
export const CLI_NPM_PACKAGE = 'kalka'

const cli = join(dirname(fileURLToPath(import.meta.url)), '..')
const root = join(cli, '..', '..')
const outdir = join(cli, 'dist-npm')

const Manifest = v.object({
  version: v.string(),
  dependencies: v.object({ 'canvaskit-wasm': v.string() })
})
const manifest = v.parse(
  v.pipe(v.string(), v.parseJson(), Manifest),
  await readFile(join(cli, 'package.json'), 'utf8')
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
  external: ['canvaskit-wasm'],
  plugins: [cssTreeDist]
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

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
      files: ['bin', 'dist'],
      engines: { node: '>=20' },
      dependencies: { 'canvaskit-wasm': manifest.dependencies['canvaskit-wasm'] }
    },
    null,
    2
  )}\n`
)
await copyFile(join(cli, 'npm', 'README.md'), join(outdir, 'README.md'))
await copyFile(join(root, 'LICENSE'), join(outdir, 'LICENSE'))
process.stdout.write(`CLI bundled into ${outdir} as ${CLI_NPM_PACKAGE}@${manifest.version}\n`)
