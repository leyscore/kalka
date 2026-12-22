import { compile } from 'tailwindcss'

export interface CompileTailwindCSSOptions {
  /** The app's own stylesheet, with its theme. It may import Tailwind itself, or leave that out. */
  css?: string
  /** Where relative imports start from. */
  base?: string
  /** Reads an imported stylesheet, where the installed package is not to be used. */
  loadStylesheet?: (id: string, base: string) => Promise<string>
}

const TAILWIND = '@import "tailwindcss";'

const COMMENT = /\/\*[\s\S]*?\*\//g
const IMPORTS_TAILWIND = /^\s*@import\s+(["'])tailwindcss(?:\/(?:(?!\1).)*)?\1/m

/** The stylesheet to compile: the app's, with Tailwind before it unless it brings it in. */
function entryStylesheet(css = ''): string {
  const own = css.trim()
  if (own === '') return TAILWIND
  return IMPORTS_TAILWIND.test(own.replaceAll(COMMENT, '')) ? own : `${TAILWIND}\n${own}`
}

/** Reads a stylesheet of the installed Tailwind, which takes a file system. */
async function readInstalled(id: string): Promise<string> {
  const file = import.meta.resolve(id === 'tailwindcss' ? 'tailwindcss/index.css' : id)
  const fs = await import(/* @vite-ignore */ 'node:fs/promises')
  return fs.readFile(new URL(file), 'utf8')
}

/** Compiles the CSS of some utility classes, given one by one or as they stand in markup. */
export async function compileTailwindCSS(
  classes: string | Iterable<string>,
  { css, base: root, loadStylesheet = readInstalled }: CompileTailwindCSSOptions = {}
): Promise<string> {
  const compiler = await compile(entryStylesheet(css), {
    base: root,
    loadStylesheet: async (id, base) => ({
      path: id,
      base,
      content: await loadStylesheet(id, base)
    })
  })
  const written = typeof classes === 'string' ? classes : Array.from(classes).join(' ')
  return compiler.build(written.match(/\S+/g) ?? [])
}
