import { expect, test } from 'bun:test'

import * as v from 'valibot'

import { dependencies } from '../package.json'

const PI_TUI = '@earendil-works/pi-tui'
const AgentSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ dependencies: v.object({ [PI_TUI]: v.string() }) })
)

// The companion lists pi-tui itself because nothing else puts it within reach of pi-mcp-adapter,
// see https://github.com/nicobailon/pi-mcp-adapter/issues/805. When this fails after an upgrade of
// @ai-sdk/harness-pi, pin the version its pi-coding-agent asks for: two copies would be installed.
test('pins pi-tui to a version pi-coding-agent accepts', async () => {
  const harnessPi = Bun.resolveSync('@ai-sdk/harness-pi', import.meta.dir)
  const manifest = Bun.resolveSync('@earendil-works/pi-coding-agent/package.json', harnessPi)
  const agent = v.parse(AgentSchema, await Bun.file(manifest).text())
  const accepted = agent.dependencies[PI_TUI]
  expect(Bun.semver.satisfies(dependencies[PI_TUI], accepted)).toBeTrue()
})
