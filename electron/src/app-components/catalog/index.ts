import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

import { compact } from 'es-toolkit'
import { parse as parseSFC } from 'vue/compiler-sfc'

import type { AppComponent, Framework } from '../protocol'
import { moduleNames, parseModule } from '../syntax'
import type { FindModule, Module } from './props'
import { reactComponents } from './react'
import { vueComponent } from './vue'

/** Folders that hold no component of the app. */
const LEFT_OUT =
  /^(?:\..*|node_modules|dist|build|out|coverage|public|e2e|tests?|__.*__|storybook-static)$/
const LEFT_OUT_FILE = /\.(?:test|spec|stories|story|cy|d)\.[^.]+$/
const FILES: Record<Framework, RegExp> = { react: /\.[jt]sx$/, vue: /\.vue$/ }
/** Enough for any app; a folder with more is not one. */
const MAX_FILES = 4000

/** Files of a project that may hold components, from its root, with `/` between folders. */
export async function componentFiles(root: string, framework: Framework): Promise<string[]> {
  const found: string[] = []
  const folders = [root]
  for (let folder = folders.pop(); folder && found.length < MAX_FILES; folder = folders.pop()) {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const path = join(folder, entry.name)
      if (entry.isDirectory() && !LEFT_OUT.test(entry.name)) folders.push(path)
      else if (
        entry.isFile() &&
        FILES[framework].test(entry.name) &&
        !LEFT_OUT_FILE.test(entry.name)
      )
        found.push(relative(root, path).split(sep).join('/'))
    }
  }
  return found.sort()
}

interface Span {
  start: number
  end: number
}

/** The scripts of a `.vue` file as one module, its template, and where its blocks are. */
export function readSFC(
  code: string,
  file: string
): { script: string; template: string; spans: Span[]; styles: Span[] } {
  const { descriptor } = parseSFC(code, { filename: file, sourceMap: false })
  const span = ({ loc }: { loc: { start: { offset: number }; end: { offset: number } } }) => ({
    start: loc.start.offset,
    end: loc.end.offset
  })
  return {
    spans: [descriptor.script, descriptor.scriptSetup].flatMap((block) =>
      block ? [span(block)] : []
    ),
    styles: descriptor.styles.map(span),
    script: compact([descriptor.script?.content, descriptor.scriptSetup?.content]).join('\n'),
    template: descriptor.template?.content ?? ''
  }
}

/** Reads the components of a project from its files, without running them. */
export async function readCatalog(
  root: string,
  framework: Framework,
  resolve: (from: string, importer: string) => Promise<string | null>
): Promise<AppComponent[]> {
  const modules = new Map<string, Promise<Module | null>>()
  const read = (file: string) => {
    const known = modules.get(file)
    if (known) return known
    const reading = readModule(root, file)
    modules.set(file, reading)
    return reading
  }
  const find: FindModule = async (from, importer) => {
    if (!/^[.@~#]|^src\//.test(from)) return null
    const file = await resolve(from, importer)
    return file === null ? null : read(file)
  }
  const files = await componentFiles(root, framework)
  const components = await Promise.all(
    files.map(async (file) => {
      const module = await read(file)
      if (!module) return []
      if (framework === 'react') return reactComponents(module, find)
      const { template } = readSFC(await readFile(join(root, file), 'utf8'), file)
      return template ? [await vueComponent(module, find, template)] : []
    })
  )
  return components.flat()
}

/** A module, or null for one with an error in it, which the editor of its author shows. */
async function readModule(root: string, file: string): Promise<Module | null> {
  try {
    const code = await readFile(join(root, file), 'utf8')
    const isSFC = file.endsWith('.vue')
    const program = parseModule(
      isSFC ? readSFC(code, file).script : code,
      isSFC ? 'script.ts' : file
    )
    return { file, program, names: moduleNames(program) }
  } catch {
    return null
  }
}
