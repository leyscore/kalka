import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

/** File contents by path; anything but text and bytes is written as JSON. */
export type Files = Record<string, unknown>

/** Writes `files` under `root`, creating the folders they need. */
export async function writeFiles(root: string, files: Files): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name)
    await mkdir(path.dirname(file), { recursive: true })
    const isRaw = typeof content === 'string' || content instanceof Uint8Array
    await writeFile(file, isRaw ? content : JSON.stringify(content))
  }
}

/** Gives `use` a new folder that holds `files`, and removes the folder once it is done. */
export async function inScratchFolder<Result>(
  files: Files,
  use: (folder: string) => Promise<Result>
): Promise<Result> {
  const folder = await mkdtemp(path.join(tmpdir(), 'kalka-tools-'))
  try {
    await writeFiles(folder, files)
    return await use(folder)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
