import { createHash } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { lock } from 'proper-lockfile'
import * as v from 'valibot'

/** Generated files by path, from the root of the repository. */
export type Outputs = ReadonlyMap<string, Uint8Array>

export interface Build {
  name: string
  /** Files and folders that the outputs depend on. */
  inputs: readonly string[]
  /** Anything else that they depend on, such as versions. */
  salt?: string
  make: () => Promise<Outputs>
}

const RecordSchema = v.object({ inputs: v.string(), outputs: v.record(v.string(), v.string()) })

const digest = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')

const isMissing = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT'

async function filesIn(root: string, input: string): Promise<string[]> {
  if ((await lstat(path.join(root, input))).isFile()) return [input]
  const entries = await readdir(path.join(root, input), { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
}

/** What changes when an input of a build does, or moves. */
export async function keyOf(root: string, { inputs, salt = '' }: Build): Promise<string> {
  const files = (await Promise.all(inputs.map((input) => filesIn(root, input)))).flat().sort()
  const digests = await Promise.all(
    files.map(async (file) => [file, digest(await readFile(path.join(root, file)))])
  )
  return digest(JSON.stringify([salt, digests]))
}

/** Refuses a path that goes through a link: writing there would change a file somewhere else. */
async function assertOwned(root: string, file: string): Promise<void> {
  const parts = path.normalize(file).split(path.sep)
  if (path.isAbsolute(file) || parts.includes('..'))
    throw new Error(`${file} is outside of the repository`)
  for (const [index] of parts.entries()) {
    const place = parts.slice(0, index + 1).join('/')
    const stats = await lstat(path.join(root, place)).catch((error: unknown) => {
      if (isMissing(error)) return undefined
      throw error
    })
    if (stats?.isSymbolicLink()) throw new Error(`${place} is a symlink; a build only writes files`)
  }
}

/**
 * Replaces a file at once, so that nobody reads half of it. The draft stays out of the file's own
 * folder: Storybook copies `public` meanwhile, and fails on a file that goes away.
 */
async function publish(
  root: string,
  draft: string,
  file: string,
  bytes: string | Uint8Array
): Promise<void> {
  const target = path.join(root, file)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(path.join(root, draft), bytes)
  await rename(path.join(root, draft), target)
}

/** Whether a build made the files that are there, from the same inputs. */
async function isCurrent(root: string, record: string, key: string): Promise<boolean> {
  try {
    const text = await readFile(path.join(root, record), 'utf8')
    const made = v.parse(v.pipe(v.string(), v.parseJson(), RecordSchema), text)
    if (made.inputs !== key) return false
    const checks = Object.entries(made.outputs).map(
      async ([file, expected]) => digest(await readFile(path.join(root, file))) === expected
    )
    return (await Promise.all(checks)).every(Boolean)
  } catch {
    // Without a record that can be read, or without one of the files, they are made again.
    return false
  }
}

/**
 * Makes the outputs of builds whose inputs changed, or that somebody changed or deleted, and
 * returns the names of those builds. Records stay in `.cache/<cache>`. Several servers may start
 * together: one of them builds while the others wait.
 */
export async function ensureBuilt(
  root: string,
  cache: string,
  builds: readonly Build[],
  { force = false }: { force?: boolean } = {}
): Promise<string[]> {
  const folder = `.cache/${cache}`
  await assertOwned(root, folder)
  await mkdir(path.join(root, folder), { recursive: true })
  const release = await lock(path.join(root, folder), {
    realpath: false,
    retries: { retries: 120, factor: 1.5, minTimeout: 100, maxTimeout: 1000 }
  })
  try {
    const made: string[] = []
    for (const build of builds) {
      const record = `${folder}/${build.name}.json`
      const draft = `${record}.tmp`
      const key = await keyOf(root, build)
      if (!force && (await isCurrent(root, record, key))) continue

      const outputs = await build.make()
      for (const file of [...outputs.keys(), record]) await assertOwned(root, file)
      for (const [file, bytes] of outputs) await publish(root, draft, file, bytes)
      // Last, so that a build that stopped half-way starts again.
      const digests = Object.fromEntries([...outputs].map(([file, bytes]) => [file, digest(bytes)]))
      await publish(root, draft, record, JSON.stringify({ inputs: key, outputs: digests }))
      made.push(build.name)
    }
    return made
  } finally {
    await release()
  }
}
