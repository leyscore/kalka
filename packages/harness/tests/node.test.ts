import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const SOURCES = path.join(import.meta.dir, '../src')

/** Runs a module under Node, which is what the companion runs on. */
const runNode = (script: string, cwd = SOURCES) =>
  spawnSync('node', ['--no-warnings', '--input-type=module', '-e', script], {
    cwd,
    encoding: 'utf8'
  })

/** These read the sources as they are, so they need a Node that runs TypeScript. */
const canRunSources = runNode(
  `const { registerHooks, stripTypeScriptTypes } = process.getBuiltinModule('node:module')
process.exit(process.features.typescript && registerHooks && stripTypeScriptTypes ? 0 : 1)`
).status

describe.skipIf(canRunSources !== 0)('under Node', () => {
  test('stdout carries the protocol alone, and npm runs stay quiet', () => {
    const { stdout, stderr } = runNode(`
import { spawnSync } from 'node:child_process'
const { reserveProtocolOutput } = await import('./output.ts')
const write = reserveProtocolOutput()
console.log('a library logs')
process.stdout.write('another writes\\n')
const child = "process.stdout.write(['loglevel', 'audit', 'fund'].map((name) => process.env['npm_config_' + name]).join())"
write(spawnSync(process.execPath, ['-e', child], { encoding: 'utf8' }).stdout)`)
    expect(stdout).toBe('silent,false,false')
    expect(stderr).toBe('a library logs\nanother writes\n')
  })

  describe('a dependency published as TypeScript', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kalka-harness-'))
    const load = "console.log((await import('typed')).life)"

    beforeAll(() => {
      const dependency = path.join(root, 'node_modules/typed')
      mkdirSync(dependency, { recursive: true })
      const manifest = { type: 'module', exports: './index.ts' }
      writeFileSync(path.join(dependency, 'package.json'), JSON.stringify(manifest))
      const source = 'enum Answer { Life = 42 }\nexport const life: Answer = Answer.Life'
      writeFileSync(path.join(dependency, 'index.ts'), source)
    })
    afterAll(() => {
      rmSync(root, { recursive: true })
    })

    test('does not load by itself', () => {
      expect(runNode(load, root).status).not.toBe(0)
    })

    test('loads once the companion has set Node up, without a warning', () => {
      const hook = JSON.stringify(path.join(SOURCES, 'typescript-dependencies.ts'))
      const setUp = `(await import(${hook})).loadTypeScriptDependencies()`
      const { stdout, stderr } = runNode(`${setUp}\n${load}`, root)
      expect(stderr).toBe('')
      expect(stdout).toBe('42\n')
    })
  })
})
