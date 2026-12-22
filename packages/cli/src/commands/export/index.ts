import { defineCommand } from 'citty'

import { either } from '#cli/format'

import { exportFromApp } from './app'
import { exportFromFile } from './file'
import { checkedFormat, FORMAT_IDS } from './formats'
import { exportOptions } from './options'
import { exportStorybookFromFile } from './storybook'

export default defineCommand({
  meta: { description: `Export a document to ${either(FORMAT_IDS)}` },
  args: exportOptions,
  run({ args }) {
    const format = checkedFormat(args)
    if (!args.file) return exportFromApp(format, args)
    if (format === 'STORYBOOK') return exportStorybookFromFile(args)
    return exportFromFile(format, args.file, args)
  }
})
