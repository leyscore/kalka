import { expect, test } from 'bun:test'

import * as v from 'valibot'

import { dependencies } from '../package.json'

const PI_TUI = '@earendil-works/pi-tui'
const AgentSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ dependencies: v.object({ [PI_TUI]: v.string() }) })
)

// pi-mcp-adapter imports pi-tui but only declares it as an optional peer, and pi-coding-agent
// nests its own copy, so the companion depends on it directly
// (https://github.com/nicobailon/pi-mcp-adapter/issues/805). An upgrade of @ai-sdk/harness-pi
// moves pi-coding-agent: this pin moves with it, or npm installs a second pi-tui that differs.
test('pins pi-tui to a version pi-coding-agent accepts', async () => {
  const harnessPi = Bun.resolveSync('@ai-sdk/harness-pi', import.meta.dir)
  const manifest = Bun.resolveSync('@earendil-works/pi-coding-agent/package.json', harnessPi)
  const agent = v.parse(AgentSchema, await Bun.file(manifest).text())
  const accepted = agent.dependencies[PI_TUI]
  expect(Bun.semver.satisfies(dependencies[PI_TUI], accepted)).toBeTrue()
})
