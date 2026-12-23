import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { bundledClaudeCode, isNewer, newerClaudeCode } from '../src/handlers/claude-code'

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'kalka-claude-code-'))
})
afterEach(() => rm(home, { recursive: true, force: true }))

async function put(path: string, content = ''): Promise<string> {
  const file = join(home, path)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, content)
  return file
}

const ADAPTER = 'node_modules/@agentclientprotocol/claude-agent-acp'
const SDK = 'node_modules/@anthropic-ai/claude-agent-sdk/package.json'
const manifest = JSON.stringify({ claudeCodeVersion: '2.1.337' })

/** An adapter as `npm install --global` leaves it on Mac and Linux. */
async function npmAdapter(): Promise<string> {
  await put(`lib/${ADAPTER}/${SDK}`, manifest)
  const program = await put(`lib/${ADAPTER}/dist/index.js`)
  await mkdir(join(home, 'bin'))
  const link = join(home, 'bin/claude-agent-acp')
  await symlink(program, link)
  return link
}

test.each([
  ['2.1.357 (Claude Code)', '2.1.337', true],
  ['2.2.0', '2.1.337', true],
  ['2.1.337', '2.1.337', false],
  ['2.1.9', '2.1.337', false],
  // The adapter may not speak to the next major version.
  ['3.0.0', '2.1.337', false],
  ['who knows', '2.1.337', false]
])('%p is newer than %p: %p', (own, bundled, newer) => {
  expect(isNewer(own, bundled)).toBe(newer)
})

test('the version an adapter brings is read where npm put it', async () => {
  expect(await bundledClaudeCode(await npmAdapter())).toBe('2.1.337')

  const shim = await put('npm/claude-agent-acp.cmd')
  expect(await bundledClaudeCode(shim)).toBeNull()
  await put(`npm/${ADAPTER}/${SDK}`, manifest)
  expect(await bundledClaudeCode(shim), 'beside the batch file on Windows').toBe('2.1.337')
})

test("the person's own Claude Code is used only when it is newer", async () => {
  const adapter = await npmAdapter()
  const claude = '/usr/local/bin/claude'
  const using = (version: string | null) =>
    newerClaudeCode({ claude, adapter, versionOf: async () => version })
  expect(await using('2.1.357 (Claude Code)')).toBe(claude)
  expect(await using('2.1.300 (Claude Code)')).toBeNull()
  expect(await using(null)).toBeNull()
  expect(
    await newerClaudeCode({ claude: null, adapter, versionOf: async () => '2.1.357' })
  ).toBeNull()
})

test('an npm batch file stands for the program it runs, if that is there', async () => {
  const adapter = await npmAdapter()
  const claude = await put('npm/claude.cmd')
  const versionOf = async () => '2.1.357 (Claude Code)'
  expect(await newerClaudeCode({ claude, adapter, versionOf })).toBeNull()
  const program = await put('npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe')
  expect(await newerClaudeCode({ claude, adapter, versionOf })).toBe(program)
})
