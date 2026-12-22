import { readFile } from 'node:fs/promises'
import path from 'node:path'

import * as v from 'valibot'

import { parseAs } from '../json.ts'

/** This repository names each workspace; a pattern would hide which packages are published. */
const folder = v.pipe(
  v.string(),
  v.check(
    (name) =>
      !/[\\*?[\]{}]/.test(name) && name.split('/').every((part) => !['', '.', '..'].includes(part)),
    'Expected a folder inside the repository, not a pattern'
  )
)

const rootManifest = v.object({ workspaces: v.pipe(v.array(folder), v.nonEmpty()) })

export function parseWorkspaceFolders(source: string, from: string): string[] {
  return parseAs(rootManifest, source, { from, expected: 'expected a workspace manifest' })
    .workspaces
}

/** The folders of the packages of the repository at `root`, as its manifest lists them. */
export async function workspaceFolders(root: string): Promise<string[]> {
  return parseWorkspaceFolders(await readFile(path.join(root, 'package.json'), 'utf8'), root)
}
