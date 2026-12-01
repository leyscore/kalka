import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'

import * as v from 'valibot'

import { repoPath } from '#tests/helpers/paths'

const Manifest = v.object({
  name: v.string(),
  version: v.string(),
  mcpServers: v.record(v.string(), v.object({ command: v.string(), args: v.array(v.string()) }))
})
const Versioned = v.object({ version: v.string() })

async function json<const S extends v.GenericSchema>(path: string, schema: S) {
  return v.parse(v.pipe(v.string(), v.parseJson(), schema), await readFile(repoPath(path), 'utf8'))
}

// Claude's plugin directory serves `plugins/kalka` from the branch it follows, so the plugin must
// name the release it ships with: its own version, and the exact `kalka-mcp` it runs (the
// directory refuses an unpinned launcher).
describe('Claude plugin bundle', () => {
  test('follows the release version and pins kalka-mcp to it', async () => {
    const { version } = await json('electron/package.json', Versioned)
    const manifest = await json('plugins/kalka/.claude-plugin/plugin.json', Manifest)
    expect(manifest.version).toBe(version)
    expect(manifest.mcpServers.kalka?.command).toBe('npx')
    expect(manifest.mcpServers.kalka?.args).toEqual(['-y', `kalka-mcp@${version}`])
  })
})
