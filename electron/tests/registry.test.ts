import { describe, expect, test } from 'bun:test'

import {
  MCP_COMMAND,
  MCP_NPM_ENTRY,
  MCP_NPM_PACKAGE,
  MCP_REGISTRY_NAME,
  mcpHTTPNpmManifest,
  mcpNpmManifest,
  mcpRegistryServer
} from '../scripts/mcp-publish'

describe('MCP publishing', () => {
  test('the npm package names the registry entry and runs the bridge', () => {
    const manifest = mcpNpmManifest('1.2.3')
    expect(manifest.version).toBe('1.2.3')
    expect(manifest.mcpName).toBe(MCP_REGISTRY_NAME)
    expect(manifest.bin[MCP_COMMAND]).toBe(`./${MCP_NPM_ENTRY}`)
  })

  test('each npm package has one program, which `npx` needs to pick it', () => {
    for (const manifest of [mcpNpmManifest('1.2.3'), mcpHTTPNpmManifest('1.2.3')])
      expect(Object.keys(manifest.bin)).toHaveLength(1)
  })

  test('the registry entry lists the release bundle and the npm package at the same version', () => {
    const server = mcpRegistryServer({
      version: '1.2.3',
      bundleSha256: 'ab'.repeat(32)
    })
    expect(server.name).toBe(MCP_REGISTRY_NAME)
    expect(server.description.length).toBeLessThanOrEqual(100)
    const [bundle, npm] = server.packages
    expect(bundle.identifier).toBe(
      'https://github.com/leyscore/kalka/releases/download/v1.2.3/kalka.mcpb'
    )
    expect(bundle.fileSha256).toBe('ab'.repeat(32))
    expect(npm).toMatchObject({
      identifier: MCP_NPM_PACKAGE,
      version: '1.2.3'
    })
  })
})
