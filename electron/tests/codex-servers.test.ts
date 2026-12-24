import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import { codexConfigFile, otherKalkaServers } from '../src/handlers/codex-servers'

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'kalka-codex-servers-'))
})
afterEach(() => rm(home, { recursive: true, force: true }))

async function serversOf(config: string) {
  const file = join(home, 'config.toml')
  await writeFile(file, config)
  return otherKalkaServers(file)
}

test("the person's connections to Kalka are turned off, without their secrets", async () => {
  const servers = await serversOf(`
model = "gpt-6.3-astra"

[mcp_servers.kalka]
url = "https://app.kalka.design/mcp"
http_headers = { Authorization = "Bearer secret" }

[mcp_servers.kalka-experimental]
command = "/Applications/Kalka"
args = ["bridge"]

[mcp_servers.designs]
url = "https://app.kalka.design/mcp"
`)
  expect(servers).toEqual({
    kalka: { url: 'https://app.kalka.design/mcp', enabled: false },
    'kalka-experimental': { command: '/Applications/Kalka', enabled: false },
    designs: { url: 'https://app.kalka.design/mcp', enabled: false }
  })
})

test('every other server stays as it is', async () => {
  expect(
    await serversOf(`
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"

[mcp_servers.lookalike]
url = "https://notkalka.design/mcp"

[mcp_servers.files]
command = "files-mcp"
`)
  ).toEqual({})
})

test('a file Codex could not read either turns nothing off', async () => {
  expect(await serversOf('[mcp_servers.kalka')).toEqual({})
  expect(await serversOf('mcp_servers = 3')).toEqual({})
  expect(await serversOf('[mcp_servers.kalka]\nenabled = true')).toEqual({})
  expect(await otherKalkaServers(join(home, 'missing.toml'))).toEqual({})
})

test("the file is the one of the person's environment", () => {
  expect(codexConfigFile({ CODEX_HOME: '/work/codex' })).toBe(join('/work/codex', 'config.toml'))
  expect(codexConfigFile({})).toBe(join(homedir(), '.codex', 'config.toml'))
})
