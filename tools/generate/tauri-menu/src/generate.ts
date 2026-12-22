import path from 'node:path'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

import { nativeMenuFiles } from './menu.ts'

const root = await resolveWorkspaceRoot(import.meta.dir)
for (const [file, content] of nativeMenuFiles()) await Bun.write(path.join(root, file), content)
