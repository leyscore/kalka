import path from 'node:path'

import { difference, uniq } from 'es-toolkit'

const GUIDE = 'AGENTS.md'
const NOT_OURS = new Set(['dist', 'node_modules', 'scratch', 'target'])

export interface Guides {
  /** The guides of the folders of the repository. */
  found: string[]
  /** The guides that the one at the root sends agents to, or nothing without it. */
  listed: string[] | undefined
}

/** Paths of guides between backticks, such as `src/AGENTS.md`. */
export function guidesNamedIn(markdown: string): string[] {
  const names = [...markdown.matchAll(/`([\w./-]+\/AGENTS\.md)`/g)].map(([, name = '']) => name)
  return uniq(names).sort()
}

export async function guidesOf(root: string): Promise<Guides> {
  // Hidden folders are skipped: they hold worktrees, which have the same guides.
  const files = (await Array.fromAsync(new Bun.Glob(`*/**/${GUIDE}`).scan({ cwd: root })))
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !file.split('/').some((folder) => NOT_OURS.has(folder)))
  const main = Bun.file(path.join(root, GUIDE))
  return {
    found: files.sort(),
    listed: (await main.exists()) ? guidesNamedIn(await main.text()) : undefined
  }
}

/** Agents only read the guide at the root by themselves, so it has to name all the others. */
export function guideErrors({ found, listed }: Guides): string[] {
  if (!listed) return [`Missing root ${GUIDE}`]
  return [
    ...difference(found, listed).map((it) => `${it} is not listed in the root ${GUIDE} map`),
    ...difference(listed, found).map((it) => `Root ${GUIDE} references missing guide ${it}`)
  ]
}
