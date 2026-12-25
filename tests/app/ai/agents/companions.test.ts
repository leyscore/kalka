import { expect, test } from 'bun:test'

import { globalInstallCommand, isOutdatedCompanion } from '@/app/ai/agents/companions'

test.each([
  ['0.15.0', false],
  ['0.12.0', true],
  ['1.15.1', true],
  // One that says nothing of its version is older than the question.
  [null, true]
])('next to an app at 0.15.1, a companion at %p is outdated: %p', (version, outdated) => {
  expect(isOutdatedCompanion(version, '0.15.1')).toBe(outdated)
})

test.each([
  ['/Users/me/.bun/bin/x', 'bun add'],
  ['C:\\Users\\me\\.bun\\bin\\x.exe', 'bun add'],
  ['/usr/local/bin/x', 'npm i'],
  [undefined, 'npm i']
])('a program at %p is replaced with %s', (path, manager) => {
  const command = globalInstallCommand('@kalka-design/mcp-http@0.15.1', path)
  expect(command).toBe(`${manager} -g @kalka-design/mcp-http@0.15.1`)
})
