import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
  bundledVersion,
  isAdaptedAgent,
  isNewer,
  newerAgentProgram,
  type AdaptedAgentID
} from '../src/handlers/own-agent'

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'kalka-own-agent-'))
})
afterEach(() => rm(home, { recursive: true, force: true }))

async function put(path: string, content = ''): Promise<string> {
  const file = join(home, path)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, content)
  return file
}

/** Each adapter as npm installs it: its name, and the package that tells its agent's version. */
const ADAPTERS = {
  'claude-code': {
    name: 'claude-agent-acp',
    manifest: '@anthropic-ai/claude-agent-sdk/package.json',
    content: JSON.stringify({ version: '0.3.337', claudeCodeVersion: '2.1.337' })
  },
  codex: {
    name: 'codex-acp',
    manifest: '@openai/codex/package.json',
    content: JSON.stringify({ version: '0.164.0' })
  }
}

/** Puts an adapter where `npm install --global` does under `root`; returns its folder. */
async function install(id: AdaptedAgentID, root: string): Promise<string> {
  const { content, manifest, name } = ADAPTERS[id]
  const folder = `${root}/node_modules/@agentclientprotocol/${name}`
  await put(`${folder}/node_modules/${manifest}`, content)
  return folder
}

/** An adapter on Mac and Linux: a link into its package. */
async function linkedAdapter(id: AdaptedAgentID): Promise<string> {
  const program = await put(`${await install(id, 'lib')}/dist/index.js`)
  await mkdir(join(home, 'bin'), { recursive: true })
  const link = join(home, 'bin', ADAPTERS[id].name)
  await symlink(program, link)
  return link
}

/** Asks for the person's own `agent`, on a computer with these programs. */
function ask(
  id: AdaptedAgentID,
  programs: Record<string, string>,
  version: string | null,
  environment = {}
) {
  const find = async (command: string) => programs[command] ?? null
  return newerAgentProgram(id, { find, versionOf: async () => version }, environment)
}

test.each([
  ['2.1.357 (Claude Code)', '2.1.337', true],
  ['codex-cli 0.179.0', '0.164.0', true],
  ['2.1.337', '2.1.337', false],
  ['2.1.9', '2.1.337', false],
  // The adapter may not speak to the next major version, and a preview promises nothing.
  ['3.0.0', '2.1.337', false],
  ['codex-cli 0.180.0-alpha.2', '0.164.0', false],
  ['who knows', '2.1.337', false]
])('%p is newer than %p: %p', (own, bundled, newer) => {
  expect(isNewer(own, bundled)).toBe(newer)
})

test.each([
  ['claude-code', '2.1.337'],
  ['codex', '0.164.0']
] as const)('the version of %s an adapter brings is read where npm put it', async (id, version) => {
  expect(await bundledVersion(id, await linkedAdapter(id))).toBe(version)

  const shim = await put(`npm/${ADAPTERS[id].name}.cmd`)
  expect(await bundledVersion(id, shim)).toBeNull()
  await install(id, 'npm')
  expect(await bundledVersion(id, shim), 'beside the batch file on Windows').toBe(version)
})

test("the person's own agent is used only when it is newer", async () => {
  const claude = { claude: '/bin/claude', 'claude-agent-acp': await linkedAdapter('claude-code') }
  const newer = '2.1.357 (Claude Code)'
  const using = { CLAUDE_CODE_EXECUTABLE: '/bin/claude' }
  expect(await ask('claude-code', claude, newer)).toEqual(using)
  expect(await ask('claude-code', claude, '2.1.300 (Claude Code)')).toEqual({})
  expect(await ask('claude-code', claude, null)).toEqual({})
  expect(await ask('claude-code', { claude: '/bin/claude' }, newer)).toEqual({})
  expect(
    await ask('claude-code', claude, newer, { CLAUDE_CODE_EXECUTABLE: '/mine' }),
    'the one they named stays'
  ).toEqual({})

  const codex = { codex: '/bin/codex', 'codex-acp': await linkedAdapter('codex') }
  expect(await ask('codex', codex, 'codex-cli 0.179.0')).toEqual({ CODEX_PATH: '/bin/codex' })
})

test('an npm batch file is started by the Codex adapter, and not by the Claude Code one', async () => {
  const codex = { codex: 'C:/npm/codex.cmd', 'codex-acp': await linkedAdapter('codex') }
  expect(await ask('codex', codex, 'codex-cli 0.179.0')).toEqual({ CODEX_PATH: codex.codex })

  const claude = {
    claude: await put('npm/claude.cmd'),
    'claude-agent-acp': await linkedAdapter('claude-code')
  }
  expect(await ask('claude-code', claude, '2.1.357')).toEqual({})
  const program = await put('npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe')
  expect(await ask('claude-code', claude, '2.1.357')).toEqual({ CLAUDE_CODE_EXECUTABLE: program })
})

test('only the agents with an adapter are asked for', () => {
  expect(['claude-code', 'codex', 'gemini-cli', 'toString', null].filter(isAdaptedAgent)).toEqual([
    'claude-code',
    'codex'
  ])
})
