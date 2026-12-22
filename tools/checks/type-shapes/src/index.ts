import path from 'node:path'

import { sourceFiles } from './files.ts'
import { duplicatesAmong, shapesIn } from './shapes.ts'

const root = process.cwd()
const shapes = await Promise.all(
  (await sourceFiles(root)).map(async (file) =>
    shapesIn(file, await Bun.file(path.join(root, file)).text())
  )
)

const duplicates = duplicatesAmong(shapes.flat())
if (duplicates.length > 0) {
  for (const group of duplicates) {
    const places = group.map(({ file, line, name }) => `  ${file}:${line} ${name}`)
    console.error(['\nDuplicate object type shape:', ...places].join('\n'))
  }
  const count = duplicates.length === 1 ? '1 duplicate' : `${duplicates.length} duplicate`
  console.error(`\nFound ${count} object type shape${duplicates.length === 1 ? '' : 's'}.`)
  process.exit(1)
}
console.log('No duplicate object type shapes found.')
