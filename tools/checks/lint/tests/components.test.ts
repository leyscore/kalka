import { expect, test } from 'bun:test'

import { describeConventions } from './helpers/conventions.ts'
import { lint } from './helpers/oxlint.ts'

const SCRIPT = '<script setup lang="ts">const id = 1</script>\n'

const component = (markup: string, path = 'src/components/Row.vue'): readonly [string, string] => [
  path,
  `${SCRIPT}<template><div>${markup}</div></template>\n`
]
const script = (source: string): readonly [string, string] => [
  'src/components/Row.vue',
  `<script setup lang="ts">${source}</script>\n<template><p /></template>\n`
]
const long = (count: number): string => `<script setup>\n${'run()\n'.repeat(count)}</script>\n`

describeConventions({
  'no-vue-style-blocks': {
    flags: [
      ['src/components/Row.vue', `${SCRIPT}<style scoped>p { color: red }</style>`],
      ['packages/vue/src/Row.vue', `${SCRIPT}<style></style>\n<style>p { color: red }</style>`]
    ],
    allows: [component('<p />'), ['docs/Row.vue', `${SCRIPT}<style>p { color: red }</style>`]]
  },
  'no-native-title-attributes-in-vue': {
    flags: [component('<button title="Save" />'), component('<p v-if="id"><b :title="id" /></p>')],
    allows: [component('<Panel title="Save" />'), component('<button data-title="Save" />')]
  },
  'no-hardcoded-tip-labels-in-vue': {
    flags: [
      component('<Tip label="Save" />'),
      component(`<Tip :label="'Save'" />`),
      component('<Tip :label="`Save`" />')
    ],
    allows: [
      component('<Tip :label="messages.save" />'),
      component('<Tip :label="`#{id} saved`" />'),
      component('<Field label="Save" />')
    ]
  },
  'no-raw-svg-in-app-vue-templates': {
    flags: [component('<svg v-if="id" />'), component('<p v-for="n in 3"><svg /></p>')],
    allows: [component('<icon-lucide-plus />')]
  },
  'no-ui-helper-calls-in-vue-templates': {
    flags: [
      component('<p :class="useButtonUI().root" />'),
      component('{{ [useMenuUI({ size: id })] }}'),
      component('<p v-if="useUI()" />')
    ],
    allows: [
      component('<p :class="button.root" />'),
      component('<p :class="useful(id)" />'),
      component('<p :class="useButtonUI().root" />', 'src/views/Row.vue')
    ]
  },
  'no-large-property-section-components': {
    flags: [['src/components/properties/fill/Fill.vue', long(300)]],
    allows: [
      ['src/components/properties/fill/Fill.vue', long(100)],
      ['src/components/canvas/Fill.vue', long(300)],
      ['src/components/properties/layout/size/SizeControls.vue', long(300)]
    ]
  },
  'no-raw-test-id-string-props': {
    flags: [
      script('defineProps<{ testId: string }>()'),
      script('defineProps<{ rowTestId?: string }>()')
    ],
    allows: [script('defineProps<{ tested: string }>()'), ['src/row.ts', 'type A = { testId: 1 }']]
  },
  'no-dynamic-data-test-id-in-vue': {
    flags: [component('<p :data-test-id="id" />')],
    allows: [
      component('<Row :data-test-id="id" />'),
      component('<p v-test-id="id" />'),
      component('<p data-test-id="row" />')
    ]
  },
  'no-test-id-helper-bind-in-vue': {
    flags: [
      component(`<p v-bind="testId('row')" />`),
      component(`<Row v-bind="{ ...testIdAttr('row') }" />`)
    ],
    allows: [component('<p v-bind="attributes(id)" />'), component(`<p :id="testId('row')" />`)]
  },
  'no-invalid-test-id-attributes': {
    flags: [
      component('<p data-testid="row" />'),
      component('<Row :test-id="id" />'),
      component('<p data-test-id="layerRow" />'),
      component('<p data-test-id />')
    ],
    allows: [component('<p data-test-id="layer-row-2" />')]
  },
  'no-raw-test-id-selectors-in-tests': {
    flags: [
      ['tests/e2e/row.ts', `page.locator('[data-test-id="row"]')`],
      ['tests/e2e/row.ts', 'page.locator(`li [data-test-id="#{id}"]`)']
    ],
    allows: [
      ['tests/e2e/row.ts', "page.getByTestId('row')"],
      ['tests/e2e/row.ts', "page.locator('[data-slot]')"],
      ['src/row.ts', `page.locator('[data-test-id="row"]')`]
    ]
  },
  'no-generated-test-id-literals': {
    flags: [
      component('<p data-test-id="toolbar-tool-pen" />'),
      ['tests/e2e/row.ts', "page.getByTestId('mobile-toolbar-flyout-shapes')"],
      ['tests/e2e/row.ts', 'page.getByTestId(`acp-permission-option-#{id}`)'],
      ['src/row.ts', "const id = 'variables-add-float'"]
    ],
    allows: [
      component('<p data-test-id="toolbar" />'),
      ['src/row.ts', "const id = 'variables-add-float-row'"],
      ['tests/helpers/test-ids.ts', 'const id = `toolbar-tool-#{tool}`'],
      ['scripts/row.ts', "const id = 'toolbar-tool-pen'"]
    ]
  },
  'no-browser-side-effects-in-vue': {
    flags: [
      script("window.addEventListener('resize', run)"),
      script("document.removeEventListener('keyup', run)"),
      script("document.createElement('a')"),
      script('localStorage.clear()'),
      script('window.sessionStorage.clear()')
    ],
    allows: [
      script("useEventListener('resize', run)"),
      script("row.addEventListener('resize', run)"),
      ['src/row.ts', "document.createElement('a')"]
    ]
  },
  'no-document-query-selector-in-vue': {
    flags: [script("document.querySelector('p')"), script("document.querySelectorAll('p')")],
    allows: [script("row.querySelector('p')"), ['src/row.ts', "document.querySelector('p')"]]
  }
})

test('two optional parts in one object are both reported', async () => {
  const findings = await lint(['no-conditional-object-spreads'], {
    'row.ts': 'run({ ...(a ? { a } : {}), ...(b ? { b } : {}) })'
  })
  expect(findings).toHaveLength(2)
})

test('a finding names what it is about', async () => {
  const findings = await lint(['no-inline-named-types', 'no-invalid-test-id-attributes'], {
    'point.ts': 'let point: { x: number; y: number }',
    'Row.vue': component('<p data-test-id="layerRow" />')[1]
  })
  const messages = findings.map(({ message }) => message).join('\n')
  expect(messages).toContain('Vector')
  expect(messages).toContain('layerRow')
})
