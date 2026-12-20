import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { isSourcePath, type SourceFile } from './measure'

async function git(cwd: string, args: string[]): Promise<Uint8Array> {
  const child = Bun.spawn(['git', ...args], { cwd, stdout: 'pipe', stderr: 'inherit' })
  const output = await new Response(child.stdout).bytes()
  if ((await child.exited) !== 0) throw new Error(`git ${args.join(' ')} failed`)
  return output
}

async function readAll(root: string, paths: string[]): Promise<SourceFile[]> {
  return Promise.all(
    paths.map(async (path) => ({ path, source: await readFile(join(root, path), 'utf8') }))
  )
}

/** The tracked source files of the working tree. */
export async function readWorkingTree(repoRoot: string): Promise<SourceFile[]> {
  const output = new TextDecoder().decode(await git(repoRoot, ['ls-files', '-z']))
  return readAll(repoRoot, output.split('\0').filter(isSourcePath))
}

/** The source files of a commit, read from git objects without touching the working tree. */
export async function readCommit(repoRoot: string, ref: string): Promise<SourceFile[]> {
  const listing = new TextDecoder().decode(
    await git(repoRoot, [
      'ls-tree',
      '-r',
      '-z',
      '--format=%(objecttype) %(objectname)\t%(path)',
      ref
    ])
  )
  const blobs = listing
    .split('\0')
    .filter((entry) => entry.startsWith('blob '))
    .map((entry) => {
      const [meta = '', path = ''] = entry.split('\t')
      return { id: meta.slice('blob '.length), path }
    })
    .filter((blob) => isSourcePath(blob.path))
  const child = Bun.spawn(['git', 'cat-file', '--batch'], {
    cwd: repoRoot,
    stdin: new TextEncoder().encode(blobs.map((blob) => `${blob.id}\n`).join('')),
    stdout: 'pipe',
    stderr: 'inherit'
  })
  const output = await new Response(child.stdout).bytes()
  if ((await child.exited) !== 0) throw new Error(`git cat-file failed for ${ref}`)
  const decoder = new TextDecoder()
  const files: SourceFile[] = []
  let offset = 0
  for (const blob of blobs) {
    const headerEnd = output.indexOf(10, offset)
    const size = Number(decoder.decode(output.subarray(offset, headerEnd)).split(' ')[2])
    const start = headerEnd + 1
    files.push({ path: blob.path, source: decoder.decode(output.subarray(start, start + size)) })
    offset = start + size + 1
  }
  return files
}
