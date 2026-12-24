import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { APP_NAME, EDITION } from '../src/edition'
import { bridgeVariables, mcpHome, serverVariables } from '../src/handlers/mcp/home'

interface BuilderConfig {
  appId: string
  productName: string
  extraMetadata?: Record<string, unknown>
  directories: { output: string }
  protocols?: unknown[]
  fileAssociations?: unknown[]
  publish?: unknown
  mac: { icon: string }
  win: { icon: string }
  linux: { icon: string; executableName: string }
}

const root = join(import.meta.dir, '..')
const manifest = (await import(join(root, 'package.json'))) as {
  default: { build: BuilderConfig }
}
const stable = manifest.default.build
// A CommonJS config, as electron-builder loads it: its `module.exports` is the import's default.
const experimental = (
  (await import(join(root, 'experimental.config.cjs'))) as {
    default: BuilderConfig
  }
).default

describe('Kalka Experimental', () => {
  test('is a second app, not an update of Kalka', () => {
    expect(experimental.appId).not.toBe(stable.appId)
    expect(experimental.productName).toBe('Kalka Experimental')
    expect(experimental.linux.executableName).not.toBe(stable.linux.executableName)
    expect(experimental.directories.output).not.toBe(stable.directories.output)
  })

  test('publishes nothing and claims no links or file types', () => {
    expect(experimental.publish).toBeNull()
    expect(experimental.protocols).toEqual([])
    expect(experimental.fileAssociations).toEqual([])
  })

  test('marks its manifest so the app names itself and keeps its own data', () => {
    expect(experimental.extraMetadata?.kalkaEdition).toBe('experimental')
  })

  test('has its own icons', () => {
    for (const icon of [experimental.mac.icon, experimental.win.icon, experimental.linux.icon]) {
      expect(icon).toContain('experimental')
      expect(existsSync(join(root, icon))).toBe(true)
    }
  })

  test('has an MCP server of its own, which its clients find', () => {
    const home = mcpHome('experimental')
    const found = { KALKA_MCP_DISCOVERY_PATH: join(homedir(), '.kalka-experimental', 'mcp.json') }
    expect(home?.port).not.toBe(7600)
    expect(bridgeVariables(home)).toEqual(found)
    expect(serverVariables(home)).toMatchObject({ ...found, PORT: `${home?.port}` })
  })

  test('the regular build stays Kalka', () => {
    expect(EDITION).toBe('stable')
    expect(APP_NAME).toBe('Kalka')
    expect(mcpHome('stable')).toBeNull()
    expect(serverVariables()).toEqual({})
  })
})
