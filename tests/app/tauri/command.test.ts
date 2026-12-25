import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { ACP_AGENTS } from '@kalka/core/constants'

import { CODEX_SERVER } from '@/app/ai/agents/codex-server'
import { npmInstallArgs } from '@/app/ai/agents/native'
import { HARNESS_PACKAGE } from '@/app/ai/harness/companion'
import { MCP_PACKAGE_NAME } from '@/app/automation/mcp/failure'
import { resolvePlatformCommand } from '@/app/tauri/command'

import { repoPath } from '#tests/helpers/paths'
import { MAC, WINDOWS } from '#tests/helpers/tauri/desktop'

describe('a command line program', () => {
  test('is run through cmd on Windows, under a name of its own', () => {
    expect(resolvePlatformCommand('painter', undefined, WINDOWS)).toEqual({
      command: 'cmd-painter',
      args: ['/c', 'painter']
    })
    expect(resolvePlatformCommand('painter', ['--stdio'], WINDOWS)).toEqual({
      command: 'cmd-painter',
      args: ['/c', 'painter', '--stdio']
    })
  })

  test('is run as it is elsewhere, or when the system is not known', () => {
    for (const system of [MAC, ''])
      expect(resolvePlatformCommand('painter', ['--stdio'], system)).toEqual({
        command: 'painter',
        args: ['--stdio']
      })
    expect(resolvePlatformCommand('painter', undefined, MAC).args).toEqual([])
  })
})

const Argument = v.union([v.string(), v.object({ validator: v.string() })])
const Program = v.object({
  name: v.string(),
  cmd: v.string(),
  args: v.union([v.boolean(), v.array(Argument)])
})
const Permission = v.object({ identifier: v.string(), allow: v.optional(v.array(v.unknown()), []) })
const Capability = v.object({ permissions: v.array(v.union([v.string(), Permission])) })

/** The programs the desktop shell lets the app start. */
async function allowedPrograms() {
  const { permissions } = v.parse(
    Capability,
    await Bun.file(repoPath('electron/capabilities/shell.json')).json()
  )
  return permissions.flatMap((permission) =>
    typeof permission !== 'string' && permission.identifier === 'shell:allow-spawn'
      ? v.parse(v.array(Program), permission.allow)
      : []
  )
}

/** Whether the shell starts a program with these arguments, checked one by one as it does. */
function accepts({ args: allowed }: v.InferOutput<typeof Program>, args: string[]): boolean {
  if (!Array.isArray(allowed)) return allowed || args.length === 0
  return (
    allowed.length === args.length &&
    allowed.every((rule, index) =>
      typeof rule === 'string' ? rule === args[index] : new RegExp(rule.validator).test(args[index])
    )
  )
}

/** Every program the app starts, with its arguments. A build installs its own version. */
async function startedPrograms(): Promise<[name: string, args: string[]][]> {
  const { version }: { version: string } = await Bun.file(repoPath('package.json')).json()
  const packages = [
    ...ACP_AGENTS.flatMap(({ adapterPackage }) => adapterPackage ?? []),
    `${MCP_PACKAGE_NAME}@${version}`,
    `${HARNESS_PACKAGE}@${version}`
  ]
  return [
    ...ACP_AGENTS.map(({ command, args }): [string, string[]] => [command, args]),
    [CODEX_SERVER.command, CODEX_SERVER.args],
    ['kalka-mcp-http', []],
    ['kalka-harness', []],
    ...packages.map((name): [string, string[]] => ['npm', npmInstallArgs(name)])
  ]
}

describe('the programs the desktop shell may start', () => {
  test.each([
    ['macOS', MAC],
    ['Windows', WINDOWS]
  ])('hold every one the app starts on %s', async (_system, userAgent) => {
    const allowed = await allowedPrograms()
    for (const [name, args] of await startedPrograms()) {
      const line = resolvePlatformCommand(name, args, userAgent)
      const program = allowed.find((candidate) => candidate.name === line.command)
      expect(program?.cmd, line.command).toBe(userAgent === WINDOWS ? 'cmd' : name)
      expect(program && accepts(program, line.args), [name, ...args].join(' ')).toBe(true)
    }
  })

  test('hold no other', async () => {
    const started = (await startedPrograms()).flatMap(([name]) => [name, `cmd-${name}`])
    const allowed = (await allowedPrograms()).map(({ name }) => name)
    expect(allowed.toSorted()).toEqual([...new Set(started)].toSorted())
  })

  test('take no other arguments, and install no other package', async () => {
    const allowed = await allowedPrograms()
    expect(allowed.filter(({ args }) => args === true)).toEqual([])

    const installers = allowed.filter(({ name }) => name.endsWith('npm'))
    expect(installers).toHaveLength(2)
    for (const other of [
      'left-pad',
      '@kalka-design/mcp-http',
      '@kalka-design/mcp-http@0.15.1 & calc'
    ])
      for (const system of [MAC, WINDOWS]) {
        const { command, args } = resolvePlatformCommand('npm', npmInstallArgs(other), system)
        const npm = installers.find(({ name }) => name === command)
        expect(npm && accepts(npm, args), `${command} ${other}`).toBe(false)
      }
  })
})
