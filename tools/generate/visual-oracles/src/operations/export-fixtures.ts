import path from 'node:path'

import { outputOption } from '#visual/options'
import { $ } from 'bun'
import { defineCommand } from 'citty'

const FIXTURES = [
  { file: 'gold-preview', page: 'Page 1', image: 'gold-preview-page-1' },
  { file: 'material3', page: 'Getting started', image: 'material3-getting-started' },
  { file: 'nuxtui', page: 'Components', image: 'nuxtui-components', heavy: true }
]

export default defineCommand({
  meta: { name: 'export-fixtures', description: 'Export a page of each large .fig fixture' },
  args: {
    output: outputOption('/tmp/kalka-fixture-visuals'),
    heavy: { type: 'boolean', default: false, description: 'Include the slowest document' }
  },
  async run({ args }) {
    for (const { file, page, image, heavy } of FIXTURES) {
      const source = `tests/fixtures/${file}.fig`
      if (heavy && !args.heavy) {
        console.log(`Skipping ${source} (${page}); pass --heavy to include it.`)
        continue
      }
      const target = path.join(args.output, `${image}.png`)
      console.log(`Exporting ${source} / ${page} → ${target}`)
      await $`mkdir -p ${args.output} && bun kalka export ${source} --page ${page} --output ${target}`
    }
  }
})
