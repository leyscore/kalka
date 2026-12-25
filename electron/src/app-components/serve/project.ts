import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
// oxlint-disable-next-line no-restricted-imports -- A package is found from the project's own folder, not from Kalka's.
import { createRequire } from 'node:module'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'

import * as v from 'valibot'

import type { Framework } from '../protocol'
import { inside, listed, nameOf, parseModule } from '../syntax'

const Dependencies = v.optional(v.record(v.string(), v.string()), {})
const Manifest = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    name: v.optional(v.string()),
    dependencies: Dependencies,
    devDependencies: Dependencies
  })
)

export interface Project {
  root: string
  name: string
  framework: Framework
  /** Where the project's own Vite is. */
  vite: string
  has: (dependency: string) => boolean
  /** The file a package has for a name such as `vite/package.json`, or null. */
  find: (name: string) => string | null
}

/** What a folder that cannot be opened lacks, by a word the app has a sentence for. */
export class ProjectError extends Error {
  override name = 'ProjectError'

  constructor(
    readonly reason: 'no-project' | 'no-framework' | 'not-installed' | 'no-vite',
    detail = ''
  ) {
    super(`${reason}${detail && `: ${detail}`}`)
  }
}

export async function readProject(root: string): Promise<Project> {
  const text = await readFile(join(root, 'package.json'), 'utf8').catch(() => null)
  const manifest = text === null ? null : v.safeParse(Manifest, text)
  if (!manifest?.success) throw new ProjectError('no-project')
  const { name, dependencies, devDependencies } = manifest.output
  const has = (dependency: string) => dependency in dependencies || dependency in devDependencies
  // One that uses both is built with the one its other files are in; React says so by its DOM.
  const framework = (['vue', 'react'] as const).find(has)
  if (!framework) throw new ProjectError('no-framework')
  const own = createRequire(join(root, 'package.json'))
  const found = (dependency: string) => {
    try {
      return own.resolve(dependency)
    } catch {
      return null
    }
  }
  if (!found(framework)) throw new ProjectError('not-installed')
  const manifestOfVite = found('vite/package.json')
  if (!manifestOfVite) throw new ProjectError('no-vite')
  return {
    root,
    name: name ?? basename(root),
    framework,
    vite: join(dirname(manifestOfVite), 'dist/node/index.js'),
    has,
    find: found
  }
}

const STYLE = /\.(?:css|scss|sass|less|styl|pcss|postcss)$/
const MODULE = /\.module\.[^.]+$/
const SCRIPTS = ['.tsx', '.ts', '.jsx', '.js', '.vue']

/** How the project's server names one of its files. */
const fromRoot = (root: string, file: string) => `/${relative(root, file).split(sep).join('/')}`

/** The file an import that starts with a dot names. */
function besideFile(from: string, importer: string): string | null {
  const base = resolve(dirname(importer), from)
  if (extname(base) && existsSync(base)) return base
  const names = [
    ...SCRIPTS.map((end) => base + end),
    ...SCRIPTS.map((end) => join(base, `index${end}`))
  ]
  return names.find((name) => existsSync(name)) ?? null
}

/**
 * The style sheets the app loads for all of its pages, which its components count on: those its
 * first script imports, or the files that one starts from.
 */
export async function globalStyles(root: string): Promise<string[]> {
  const html = await readFile(join(root, 'index.html'), 'utf8').catch(() => '')
  const scripts = [...html.matchAll(/<script[^>]*\ssrc=["']([^"']+)["']/g)].map(([, src]) =>
    join(root, src)
  )
  const linked = [...html.matchAll(/<link[^>]*\shref=["']([^"']+)["']/g)]
    .map(([, href]) => join(root, href))
    .filter((file) => STYLE.test(file) && existsSync(file))
  const usual = SCRIPTS.flatMap((end) => [`src/main${end}`, `src/index${end}`, `src/client${end}`])
  const entries = scripts.length > 0 ? scripts : usual.map((file) => join(root, file))
  const styles = new Set(linked.map((file) => fromRoot(root, file)))
  let files = entries.filter((file) => existsSync(file))
  // The first script often loads one component, which loads the styles.
  for (let depth = 0; depth < 3 && styles.size === 0; depth++) {
    const next: string[] = []
    for (const file of files) {
      if (file.endsWith('.vue')) continue
      for (const { from, isBare } of await importsOf(file)) {
        // A sheet of a package, or one a tool makes, such as `virtual:uno.css`.
        if (isBare && !/^(?:\.|[@~]\/)/.test(from)) {
          if (STYLE.test(from) || from.startsWith('@fontsource')) styles.add(from)
          continue
        }
        const isAliased = /^[@~]\//.test(from)
        const path = isAliased
          ? besideFile(`./${from.slice(2)}`, join(root, 'src', 'index.ts'))
          : from.startsWith('.') && besideFile(from, file)
        if (path && STYLE.test(path)) {
          if (isBare && !MODULE.test(path)) styles.add(fromRoot(root, path))
        } else if (path) next.push(path)
      }
    }
    files = next
  }
  return [...styles]
}

async function importsOf(file: string): Promise<{ from: string; isBare: boolean }[]> {
  try {
    const program = parseModule(await readFile(file, 'utf8'), file)
    return listed(program, 'body').flatMap((statement) => {
      const from =
        statement.type === 'ImportDeclaration' ? nameOf(inside(statement, 'source')) : undefined
      return from ? [{ from, isBare: listed(statement, 'specifiers').length === 0 }] : []
    })
  } catch {
    return []
  }
}
