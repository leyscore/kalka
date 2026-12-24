import { expect, test } from 'bun:test'

import { lint } from './helpers/oxlint.ts'

const rules = ['no-component-root-sibling-folder', 'no-sibling-domain-prefixed-files']

test('files that belong in the folder beside them are found, whatever else shares the word', async () => {
  const findings = await lint(rules, {
    'src/components/LayerRow.vue': '<script setup>const a = 1</script>',
    'src/components/LayerRow/Name.vue': '<script setup>const a = 1</script>',
    'src/components/Tooltip.vue': '<script setup>const a = 1</script>',
    'shared/list/index.ts': '',
    'shared/list-order.ts': '',
    'shared/list-order.test.ts': '',
    'shared/page-list.ts': '',
    'shared/listing.ts': ''
  })
  expect(findings.map(({ file, rule }) => [rule, file]).sort()).toEqual([
    ['no-component-root-sibling-folder', 'src/components/LayerRow.vue'],
    ['no-sibling-domain-prefixed-files', 'shared/list-order.test.ts'],
    ['no-sibling-domain-prefixed-files', 'shared/list-order.ts']
  ])
})
