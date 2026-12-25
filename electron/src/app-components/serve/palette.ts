import { globSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { LEFT_OUT_FOLDER } from '../write/sheets'
import type { Project } from './project'

/** Color variables of a sheet, as Tailwind's `@theme` has them. */
const COLOR = /--color-([\w-]+)\s*:\s*([^;}]+)[;}]/g

/**
 * The colors a project's classes can name, such as `brand` in `bg-brand`, by name: Tailwind's own
 * and those its sheets add. A page itself holds only those it already uses.
 */
export async function readPalette({ root, has, find }: Project): Promise<Record<string, string>> {
  if (!has('tailwindcss')) return {}
  const sheets = globSync('**/*.{css,pcss,postcss}', {
    cwd: root,
    exclude: (name) => LEFT_OUT_FOLDER.test(name)
  }).map((file) => join(root, file))
  const own = find('tailwindcss/theme.css')
  const colors = new Map<string, string>()
  for (const file of own ? [own, ...sheets] : sheets) {
    const css = await readFile(file, 'utf8').catch(() => '')
    const themes = file === own ? [css] : (css.match(/@theme\b[^{]*\{[^}]*\}/g) ?? [])
    for (const theme of themes)
      for (const [, name, value] of theme.matchAll(COLOR)) {
        if (value.trim() !== 'initial') colors.set(name, value.trim())
      }
  }
  return Object.fromEntries(colors)
}
