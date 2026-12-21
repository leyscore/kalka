import path from 'node:path'

import { releaseNotes } from './changelog/notes.ts'

const [version, output] = Bun.argv.slice(2)
if (!version || !output)
  throw new Error('Usage: bun extract-release-notes.ts <version> <output file>')

const changelog = await Bun.file(path.resolve('CHANGELOG.md')).text()
await Bun.write(path.resolve(output), releaseNotes(changelog, version))
