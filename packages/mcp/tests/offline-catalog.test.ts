import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { omit } from 'es-toolkit'
import * as v from 'valibot'

import { startServer } from '../src/server'

/**
 * The Kalka server answers an agent's discovery requests itself while the app is closed, from a
 * copy of what the app's MCP server lists. This test reads that list from the real server and
 * fails when the copy differs; `bun run generate:mcp-catalog` rewrites the copy.
 */
function catalogPath(): string {
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'bun.lock')))
      return join(dir, 'server/src/agents/offline-catalog.json')
    if (dirname(dir) === dir) throw new Error('No repository root above this test')
  }
}

const CATALOG = catalogPath()
const UPDATE = process.env.KALKA_UPDATE_MCP_CATALOG === '1'
const TOKEN = 'offline-catalog-token'

async function liveCatalog() {
  const handle = await startServer({
    httpPort: 0,
    withTcp: true,
    // Never the app's own socket, which a running Kalka holds.
    socketPath:
      process.platform === 'win32' ? null : join(tmpdir(), `kalka-catalog-${process.pid}.sock`),
    authToken: TOKEN,
    mcpRoot: null
  })
  const client = new Client({ name: 'offline-catalog', version: '0.0.0' })
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${handle.httpPort}/mcp`), {
        // The catalog stands in for the app as a remote agent sees it.
        requestInit: { headers: { Authorization: `Bearer ${TOKEN}`, 'x-kalka-remote': '1' } }
      })
    )
    const capabilities = client.getServerCapabilities() ?? {}
    return {
      serverInfo: client.getServerVersion(),
      instructions: client.getInstructions(),
      capabilities,
      tools: (await client.listTools()).tools,
      prompts: capabilities.prompts ? (await client.listPrompts()).prompts : [],
      resources: capabilities.resources ? (await client.listResources()).resources : []
    }
  } finally {
    await client.close().catch(() => undefined)
    await handle.close()
  }
}

describe('offline MCP catalog', () => {
  test('matches what the app lists', async () => {
    const live = await liveCatalog()
    if (UPDATE) await writeFile(CATALOG, `${JSON.stringify(live, null, 2)}\n`)
    const parsed = v.safeParse(
      v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown())),
      await readFile(CATALOG, 'utf8')
    )
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    // A release changes the version alone; the copy stays valid until the tools change.
    expect(omit(parsed.output, ['serverInfo'])).toEqual(omit(live, ['serverInfo']))
    expect(live.tools.length).toBeGreaterThan(0)
    // Remote agents are not offered a tool that runs any script.
    expect(live.tools.map((tool) => tool.name)).not.toContain('use_figma')
  })
})
