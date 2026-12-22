import { expect, test } from 'bun:test'

import { packageQuality } from '#package-quality/commands'
import { renderUsage } from 'citty'

test('the command line offers the checks, the smoke test and both', async () => {
  const usage = await renderUsage(packageQuality)
  for (const name of ['check', 'smoke', 'verify']) expect(usage).toContain(name)
  expect(Object.keys(packageQuality.subCommands ?? {})).toEqual(['check', 'smoke', 'verify'])
})
