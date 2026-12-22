import { expect, test } from 'bun:test'
import { homedir } from 'node:os'

import { resolveMCPRoot } from '../src/root'

test('the shared folder is the one set, or the home folder on Windows', () => {
  expect(resolveMCPRoot(' /designs ')).toBe('/designs')
  expect(resolveMCPRoot(undefined, 'win32')).toBe(homedir())
})
