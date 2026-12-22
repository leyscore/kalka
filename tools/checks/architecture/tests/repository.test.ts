import { describe, expect, test } from 'bun:test'

import { violationsIn } from './helpers/repository.ts'

const empty = (...paths: string[]): Record<string, string> =>
  Object.fromEntries(paths.map((path) => [path, '']))

describe('placement', () => {
  test('tools have a role, a domain, and a fixed layout', async () => {
    const misplaced = [
      'tools/lint/src/plugin.ts',
      'tools/run.ts',
      'tools/checks/Lint/src/plugin.ts',
      'tools/checks/lint/helpers/run.ts',
      'tools/checks/lint/plugin.ts',
      'tools/checks/lint/tests/run.ts'
    ]
    const wellPlaced = [
      'tools/checks/lint/src/rules/names.ts',
      'tools/checks/lint/tests/helpers/run.ts',
      'tools/checks/lint/tests/rules/names.test.ts',
      'tools/checks/lint/package.json'
    ]
    expect(await violationsIn(empty(...misplaced, ...wellPlaced))).toEqual(
      misplaced.map((path) => `strict-tools-layout ${path}`).sort()
    )
  })

  test('each kind of test has its folder and suffix', async () => {
    const misplaced = [
      'tests/app/open.spec.ts',
      'tests/e2e/open.test.ts',
      'tests/e2e/open.tmp.spec.ts',
      'tests/engine/io/open.ts',
      'tests/figma/open.ts',
      'tests/integration/open.ts',
      'tests/open.test.ts'
    ]
    const wellPlaced = [
      'tests/app/open.test.ts',
      'tests/e2e/fixtures.ts',
      'tests/e2e/open.spec.ts',
      'tests/engine/io/helpers.ts',
      'tests/engine/io/open.bench.ts',
      'tests/engine/io/open.test.ts',
      'tests/engine/io/visual/compare.ts',
      'tests/fixtures/open.fig',
      'tests/helpers/open.ts'
    ]
    expect(await violationsIn(empty(...misplaced, ...wellPlaced))).toEqual(
      misplaced.map((path) => `strict-test-file-placement ${path}`)
    )
  })

  test('three files with the same first word need a folder', async () => {
    const pair = empty('src/app/menu-items.ts', 'src/app/menu-open.test.ts', 'src/app/menu.ts')
    expect(await violationsIn(pair)).toEqual([])
    expect(await violationsIn({ ...pair, 'src/app/menu-row.vue': '' })).toEqual([
      'prefer-domain-folders-over-filename-prefixes src/app'
    ])
    const named = empty(
      ...['any', 'gap', 'text'].map((id) => `packages/core/src/lint/rules/no-${id}.ts`)
    )
    expect(await violationsIn(named)).toEqual([])
  })

  test('the root keeps its own guides only', async () => {
    expect(await violationsIn(empty('README.md', 'NOTES.md', 'docs/notes.md'))).toEqual([
      'no-root-markdown-clutter NOTES.md'
    ])
  })

  test('a root script only starts a tool', async () => {
    expect(
      await violationsIn({
        'scripts/check.ts': "#!/usr/bin/env bun\nimport '../tools/checks/docs/src/check.ts'\n",
        'scripts/release.ts': "#!/usr/bin/env bun\nimport '../tools/x.ts'\nrelease()\n"
      })
    ).toEqual(['scripts-are-entrypoint-shims scripts/release.ts'])
  })
})

describe('components', () => {
  test('no part of a template sets a title', async () => {
    const template = `<template>
  <Panel title="Fill">
    <p v-if="on" :title="hint" />
    <p data-title="Fill" v-model:title="hint" />
  </Panel>
</template>`
    const rule = 'no-native-title-attributes-in-vue'
    expect(
      await violationsIn({
        'src/Fill.vue': template,
        'packages/vue/src/Fill.vue': template,
        'packages/docs/Fill.vue': template
      })
    ).toEqual([
      `${rule} packages/vue/src/Fill.vue:2`,
      `${rule} packages/vue/src/Fill.vue:3`,
      `${rule} src/Fill.vue:2`,
      `${rule} src/Fill.vue:3`
    ])
  })

  test('shared components have no test ids', async () => {
    const source = '<template>\n  <p data-test-id="row" /><b v-test-id="row" />\n</template>'
    const rule = 'no-production-test-ids-in-shared-layers'
    expect(
      await violationsIn({
        'packages/vue/src/primitives/Row/Row.vue': source,
        'src/components/Row.vue': source,
        'src/components/ui/demo/Row.vue': source,
        'src/components/ui/Row.stories.ts': 'const testId = 1'
      })
    ).toEqual([
      `${rule} packages/vue/src/primitives/Row/Row.vue:2`,
      `${rule} packages/vue/src/primitives/Row/Row.vue:2`
    ])
  })
})
