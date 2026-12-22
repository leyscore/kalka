import { expect, test } from 'bun:test'

import * as v from 'valibot'

import { dependencies } from '../package.json'

const PI_TUI = '@earendil-works/pi-tui'
const AgentSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ dependencies: v.object({ [PI_TUI]: v.string() }) })
)

// pi-mcp-adapter needs pi-tui without installing it (nicobailon/pi-mcp-adapter#805), so the
// companion lists it. The version has to be one pi-coding-agent accepts too: with two copies in
// place, the terminal breaks. Raise it whenever @ai-sdk/harness-pi brings a new pi-coding-agent.
test('pins pi-tui to a version pi-coding-agent accepts', async () => {
  const harnessPi = Bun.resolveSync('@ai-sdk/harness-pi', import.meta.dir)
  const manifest = Bun.resolveSync('@earendil-works/pi-coding-agent/package.json', harnessPi)
  const agent = v.parse(AgentSchema, await Bun.file(manifest).text())
  const accepted = agent.dependencies[PI_TUI]
  expect(Bun.semver.satisfies(dependencies[PI_TUI], accepted)).toBeTrue()
})
