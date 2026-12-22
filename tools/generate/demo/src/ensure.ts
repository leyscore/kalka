import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { type Zippable, zipSync } from 'fflate'
import type { Plugin } from 'vite'

import { type Build, ensureBuilt } from '@kalka/build-cache-tools'
import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools/workspace'

/** Learn the basics, the lesson that `/demo` opens, as a Kalka folder. */
const LESSON = 'assets/demo/learn-the-basics'
/** The document of the browser tests, which no build of the app has. */
const FIXTURE = '.cache/demo/fixture.fig'

/** What draws the fixture: this tool, and the packages that lay it out and write it. */
const ENGINE = ['core', 'design-jsx', 'dom-css', 'emit', 'fig', 'kiwi', 'scene-graph']
const FIXTURE_INPUTS = [
  'tools/generate/demo/package.json',
  'tools/generate/demo/src',
  ...ENGINE.map((name) => `packages/${name}/src`),
  'packages/cli/src/render',
  'electron/src/render-host.ts',
  'bun.lock',
  'package.json'
]

/** Zips a Kalka folder; without the dates of its files, the same folder gives the same bytes. */
async function zipFolder(folder: string): Promise<Uint8Array> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !/(?:^|\/)\./.test(file))
  const zip: Zippable = {}
  for (const file of files.sort())
    zip[file] = [await readFile(path.join(folder, file)), { mtime: Date.UTC(2026, 0, 1) }]
  return zipSync(zip)
}

/** Draws the fixture in Bun: Vite, which calls this in Node, never loads the engine. */
async function drawFixture(root: string): Promise<Uint8Array> {
  const folder = await mkdtemp(path.join(tmpdir(), 'kalka-demo-'))
  try {
    const file = path.join(folder, 'fixture.fig')
    const script = fileURLToPath(new URL('write.ts', import.meta.url))
    await promisify(execFile)('bun', [script, file], { cwd: root })
    return await readFile(file)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/**
 * Makes `public/demo.kalka`, and the fixture of the browser tests unless told not to, when what
 * they come from changed. The configuration of Vite calls it before it serves or bundles.
 */
export async function ensureDemoDocument({
  root,
  force,
  fixture = true
}: { root?: string; force?: boolean; fixture?: boolean } = {}): Promise<void> {
  const from = root ?? (await resolveWorkspaceRoot(fileURLToPath(import.meta.url)))
  const lesson: Build = {
    name: 'lesson',
    inputs: [LESSON],
    make: async () => new Map([['public/demo.kalka', await zipFolder(path.join(from, LESSON))]])
  }
  const tests: Build = {
    name: 'fixture',
    inputs: FIXTURE_INPUTS,
    make: async () => new Map([[FIXTURE, await drawFixture(from)]])
  }
  const builds = fixture ? [lesson, tests] : [lesson]
  for (const name of await ensureBuilt(from, 'demo', builds, { force }))
    console.info(`Generated the demo ${name}`)
}

/** Serves the fixture at `/demo-fixture.fig` in development. */
export function demoFixturePlugin(root: string): Plugin {
  return {
    name: 'kalka-demo-fixture',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/demo-fixture.fig', async (_request, response) => {
        const fixture = await readFile(path.join(root, FIXTURE)).catch(() => undefined)
        response.statusCode = fixture ? 200 : 404
        if (fixture) response.setHeader('Content-Type', 'application/octet-stream')
        response.end(fixture)
      })
    }
  }
}
