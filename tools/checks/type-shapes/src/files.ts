const ROOTS = [
  'src',
  'packages/core/src',
  'packages/vue/src',
  'packages/cli/src',
  'packages/mcp/src',
  'tests',
  'tools'
]

const NOT_OURS = new Set(['.worktrees', 'coverage', 'dist', 'node_modules'])

/** Whether a TypeScript file is written by hand in this repository. */
export function isOurs(file: string): boolean {
  return !file.endsWith('.d.ts') && !file.split(/[/\\]/).some((folder) => NOT_OURS.has(folder))
}

export async function sourceFiles(root: string, folders = ROOTS): Promise<string[]> {
  const files = await Promise.all(
    folders.map(async (folder) => {
      const found = new Bun.Glob('**/*.{ts,tsx}').scan({ cwd: `${root}/${folder}` })
      return (await Array.fromAsync(found)).filter(isOurs).map((file) => `${folder}/${file}`)
    })
  )
  return files.flat().sort()
}
