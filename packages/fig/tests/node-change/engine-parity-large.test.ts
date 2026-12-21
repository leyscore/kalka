import { expect, test } from 'bun:test'

import { engineMismatches } from '../helpers/engine-parity'
import { readFixtureBytes } from '../helpers/fig-fixtures'

// Every record of the two large fixtures: tens of thousands of real layers each.
for (const name of ['material3.fig', 'nuxtui.fig']) {
  test(`the engine converts ${name} as the JavaScript conversion does`, () => {
    expect(engineMismatches(readFixtureBytes(name))).toEqual([])
  }, 120_000)
}
