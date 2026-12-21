import { expect, test } from 'bun:test'

import { scopeOf } from '#ci/scope'

const documentation = [
  'AGENTS.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'LICENSE',
  'README.md',
  'openspec/changes/proposal.md',
  'packages/core/AGENTS.md',
  'packages/core/README.md',
  'packages/docs/programmable/sdk/index.md',
  'packages/docs/public/Logo.SVG',
  'plugins/kalka/skills/kalka/SKILL.md',
  'plugins/kalka/skills/kalka/assets/LICENSE.txt',
  'src/app/AGENTS.md'
]

test.each(documentation)('%s is documentation', (file) => {
  expect(scopeOf([file])).toBe('docs')
})

test.each([
  '.github/workflows/ci.yml',
  'bun.lock',
  'new-folder/README.md',
  'openspec/schema.json',
  'package.json',
  'packages/core/README.md.ts',
  'packages/core/notes.md',
  'packages/core/src/README.md',
  'packages/core/src/AGENTS.md.ts',
  'packages/design-jsx/src/reference/authoring.md',
  'packages/docs/.vitepress/config.ts',
  'packages/docs/demo.vue',
  'plugins/kalka/skills/kalka/scripts/create.ts',
  'src/app/agents.md',
  'src/app/ai/chat/system-prompt.md'
])('%s is code, whatever changes with it', (file) => {
  expect(scopeOf([file])).toBe('code')
  expect(scopeOf([...documentation, file])).toBe('code')
})

test('documentation can change together, and no file at all is suspicious', () => {
  expect(scopeOf(documentation)).toBe('docs')
  expect(scopeOf([])).toBe('code')
})
