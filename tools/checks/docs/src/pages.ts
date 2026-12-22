import { existsSync } from 'node:fs'
import path from 'node:path'

export interface Site {
  folder: string
  /** The Markdown pages, relative to the folder. */
  pages: string[]
}

export async function openSite(folder: string): Promise<Site> {
  const files = new Bun.Glob('**/*.md').scan({ cwd: folder })
  const pages = (await Array.fromAsync(files))
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !file.split('/').includes('node_modules'))
  return { folder, pages: pages.sort() }
}

/**
 * Whether the site serves `address`: as a file, as a page without its extension or as the index
 * of a folder. It is relative to the folder of the page `from`, or to the site after a slash.
 */
export function isServed({ folder }: Site, address: string, from = ''): boolean {
  const start = address.startsWith('/') ? folder : path.join(folder, path.dirname(from))
  const file = path.resolve(path.join(start, address))
  const candidates = path.extname(file) ? [file] : [file, `${file}.md`, `${file}/index.md`]
  return candidates.some((candidate) => existsSync(candidate))
}
