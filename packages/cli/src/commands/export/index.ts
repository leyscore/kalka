import { defineCommand } from 'citty'

import { either } from '#cli/format'

import { exportFromApp } from './app'
import { exportFromFile } from './file'
import { checkedFormat, FORMAT_IDS } from './formats'
import { exportOptions } from './options'
import { exportSiteFromFile, siteFramework } from './site'
import { exportStorybookFromFile } from './storybook'

export default defineCommand({
  meta: { description: `Export a document to ${either(FORMAT_IDS)}` },
  args: exportOptions,
  run({ args }) {
    const format = checkedFormat(args)
    if (!args.file) return exportFromApp(format, args)
    if (format === 'STORYBOOK') return exportStorybookFromFile(args)
    const framework = siteFramework(format)
    if (framework) return exportSiteFromFile(framework, args.file, args)
    return exportFromFile(format, args.file, args)
  }
})
