import { expect, test } from 'bun:test'

import { violationsIn } from './helpers/repository.ts'

/** The importing file, what it imports, and the rules that object. */
const crossings: [file: string, specifier: string, rules: string[]][] = [
  // Packages, the app, and each other's aliases.
  ['packages/fig/src/read.ts', '@/app/shell', ['no-app-imports-in-workspace-packages']],
  ['packages/fig/src/read.ts', '#fig/archive', []],
  ['packages/fig/tests/read.test.ts', '#fig/archive', []],
  ['packages/fig/src/read.ts', '#core/editor', ['no-foreign-package-local-aliases']],
  ['packages/mcp/tests/run.test.ts', '#mcp/run', ['no-foreign-package-local-aliases']],
  ['tests/app/shell.test.ts', '#core/editor', []],
  ['packages/core/src/read.ts', 'vue', ['no-ui-imports-in-core']],
  ['packages/core/src/read.ts', '@vueuse/core', ['no-ui-imports-in-core']],
  ['packages/core/src/read.ts', '@kalka/vue/canvas', ['no-ui-imports-in-core']],
  ['packages/core/src/read.ts', 'vue-parser', []],
  [
    'src/app/open.ts',
    '#core/editor',
    ['no-foreign-package-local-aliases', 'no-package-internals-in-app']
  ],
  ['src/app/open.ts', '../../packages/fig/src/read', ['no-package-internals-in-app']],
  ['src/app/open.ts', '@kalka/core/editor', []],

  // Code that is not meant to be imported.
  ['src/app/open.ts', '../../scratch/idea', ['no-prototype-or-generated-imports']],
  ['src/app/open.ts', '../../electron/generated/menu.json', ['no-prototype-or-generated-imports']],
  ['electron/src/menu.ts', '../generated/menu.json', []],
  [
    'packages/core/src/kiwi/read.ts',
    './schema-runtime/bytes',
    ['no-prototype-or-generated-imports']
  ],
  ['packages/core/src/kiwi/read.ts', './schema-runtime/index.ts', []],
  ['packages/core/src/kiwi/schema-runtime/index.ts', './bytes', []],

  // Layers of the app.
  ['src/app/open.ts', '@/components/Panel.vue', ['no-app-imports-components-or-views']],
  ['src/app/open.ts', '@/components/ui/toast', []],
  [
    'src/app/open.ts',
    '@/views/Editor.vue',
    ['no-app-imports-components-or-views', 'no-views-imported-outside-entry']
  ],
  [
    'src/components/Panel.vue',
    '../views/Editor.vue',
    ['no-components-import-views', 'no-views-imported-outside-entry']
  ],
  ['src/router.ts', '@/views/Editor.vue', []],
  ['src/components/ui/Row.vue', '../Panel.vue', ['no-non-ui-imports-in-shared-ui']],
  ['src/components/ui/Row.vue', '@/app/shell', ['no-app-imports-in-shared-ui']],
  ['src/components/ui/Row.vue', './Label.vue', []],
  [
    'src/components/chat/Chat.vue',
    '@/components/properties/Fill.vue',
    ['no-property-panel-internals-outside-panel']
  ],
  ['src/components/DesignPanel.vue', './properties/Fill.vue', []],
  ['src/components/properties/Stroke.vue', './Fill.vue', []],
  [
    'src/components/canvas/Ruler.vue',
    '@/components/properties/Fill.vue',
    ['no-property-panel-imports-in-canvas', 'no-property-panel-internals-outside-panel']
  ],

  // Kinds of tests.
  ['tests/e2e/open.spec.ts', 'bun:test', ['no-engine-only-assertions-in-e2e']],
  ['tests/e2e/open.spec.ts', '../engine/io/helpers', ['no-engine-only-assertions-in-e2e']],
  ['tests/engine/io/read.test.ts', '../../e2e/fixtures', ['no-e2e-imports-in-engine-tests']],
  ['tests/engine/io/read.test.ts', 'bun:test', []]
]

test.each(crossings)('%s importing %s', async (file, specifier, rules) => {
  const source = `const first = 1\n\nimport { it } from '${specifier}'\n`
  expect(await violationsIn({ [file]: source })).toEqual(rules.map((rule) => `${rule} ${file}:3`))
})

test('every form of import counts', async () => {
  const file = 'src/components/Panel.vue'
  // Spelled apart, so that this file does not import a view itself.
  const view = "'@/views/A.vue'"
  const forms = [
    `import ${view}`,
    `import type { A } from ${view}`,
    `import {\n  a,\n  b\n} from ${view}`,
    `export * from ${view}`,
    `export { a } from ${view}`,
    `const open = () => import(${view})`
  ]
  for (const form of forms) {
    expect(await violationsIn({ [file]: form })).toContain(`no-components-import-views ${file}:1`)
  }
  expect(await violationsIn({ [file]: "export const page = '@/views/A.vue'" })).toEqual([])
})
