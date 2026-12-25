import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as v from 'valibot'

const Manifest = v.object({
  name: v.string(),
  version: v.string(),
  mcpServers: v.record(v.string(), v.object({ command: v.string(), args: v.array(v.string()) }))
})
const Versioned = v.object({ version: v.string() })

/** A path from the closest folder above with a `bun.lock`, wherever this test moves. */
function repoPath(path: string): string {
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'bun.lock'))) return join(dir, path)
    if (dirname(dir) === dir) throw new Error('No repository root above this test')
  }
}

async function json<const S extends v.GenericSchema>(path: string, schema: S) {
  return v.parse(v.pipe(v.string(), v.parseJson(), schema), await readFile(repoPath(path), 'utf8'))
}

// Claude's plugin directory serves `plugins/kalka` from the branch it follows, so the plugin must
// name the release it ships with: its own version, and the exact `@kalka-design/mcp` it runs (the
// directory refuses an unpinned launcher).
describe('Claude plugin bundle', () => {
  test('follows the release version and pins its MCP server to it', async () => {
    const { version } = await json('electron/package.json', Versioned)
    const manifest = await json('plugins/kalka/.claude-plugin/plugin.json', Manifest)
    expect(manifest.version).toBe(version)
    expect(manifest.mcpServers.kalka?.command).toBe('npx')
    expect(manifest.mcpServers.kalka?.args).toEqual(['-y', `@kalka-design/mcp@${version}`])
  })
})
