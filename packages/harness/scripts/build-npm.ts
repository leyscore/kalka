/**
 * Lays out the companion as the npm package people install, published by
 * `.github/workflows/cli.yml` for each release: the built program, without what only this
 * repository needs. Run it after `bun run build`.
 */
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as v from 'valibot'

/** The package the app installs (`src/app/ai/harness/companion.ts`). */
const HARNESS_NPM_PACKAGE = '@kalka-design/harness'

const harness = join(dirname(fileURLToPath(import.meta.url)), '..')
const outdir = join(harness, 'dist-npm')

const Manifest = v.object({
  version: v.string(),
  license: v.string(),
  repository: v.unknown(),
  bin: v.record(v.string(), v.string()),
  dependencies: v.record(v.string(), v.string())
})
const { version, license, repository, bin, dependencies } = v.parse(
  v.pipe(v.string(), v.parseJson(), Manifest),
  await readFile(join(harness, 'package.json'), 'utf8')
)

await rm(outdir, { recursive: true, force: true })
await mkdir(outdir, { recursive: true })
await cp(join(harness, 'dist'), join(outdir, 'dist'), {
  recursive: true,
  filter: (path) => !/\.(map|d\.mts)$/.test(path)
})
const manifest = {
  name: HARNESS_NPM_PACKAGE,
  version,
  description: "Runs the Pi coding agent for the chat of Kalka's desktop app.",
  license,
  homepage: 'https://kalka.design',
  repository,
  bugs: 'https://github.com/leyscore/kalka/issues',
  type: 'module',
  bin,
  files: ['dist'],
  engines: { node: '>=22.15' },
  dependencies
}
await writeFile(join(outdir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
await copyFile(join(harness, 'README.md'), join(outdir, 'README.md'))
await copyFile(join(harness, '..', '..', 'LICENSE'), join(outdir, 'LICENSE'))
process.stdout.write(`Companion laid out in ${outdir} as ${HARNESS_NPM_PACKAGE}@${version}\n`)
