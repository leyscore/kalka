import path from 'node:path'

import { changelogErrors } from './changelog/validate.ts'

const file = path.resolve(Bun.argv[2] ?? 'CHANGELOG.md')
const errors = changelogErrors(await Bun.file(file).text())

if (errors.length > 0) {
  console.error(['Changelog validation failed:', ...errors].join('\n- '))
  process.exit(1)
}
console.log(`Changelog validation passed: ${file}`)
