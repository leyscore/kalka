import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

import { architecture } from '#architecture/plugin.ts'
import type { TreeNode } from '#architecture/tree.ts'

function treeAt(path: string): TreeNode {
  const children = readdirSync(path, { withFileTypes: true }).map((entry): TreeNode => {
    const child = join(path, entry.name)
    return entry.isDirectory() ? treeAt(child) : { type: 'file', path: child }
  })
  return { type: 'folder', path, children }
}

/**
 * What the architecture rules find in a repository made of `files`, as `rule path:line` entries in
 * alphabetical order.
 */
export async function violationsIn(files: Record<string, string>): Promise<string[]> {
  const folder = mkdtempSync(join(tmpdir(), 'kalka-architecture-'))
  try {
    await Promise.all(
      Object.entries(files).map(([path, text]) => Bun.write(join(folder, path), text))
    )
    const root = treeAt(folder)
    return architecture.ruleDefinitions
      .flatMap(({ check, name }) =>
        check(root).diagnostics.map(({ location }) => {
          const line = location.line === undefined ? '' : `:${location.line}`
          return `${name.replace('kalka/', '')} ${relative(folder, location.path)}${line}`
        })
      )
      .sort()
  } finally {
    rmSync(folder, { recursive: true })
  }
}
