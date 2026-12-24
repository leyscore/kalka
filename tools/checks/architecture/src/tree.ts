import { readFileSync } from 'node:fs'
import { extname, relative, sep } from 'node:path'
import { dirname, join } from 'node:path/posix'

/** The part of Steiger's file tree that the rules read. */
export interface TreeNode {
  type: 'file' | 'folder'
  path: string
  children?: TreeNode[]
}

export interface Position {
  line: number
  column: number
}

export interface Import {
  specifier: string
  /** The repository path it leads to, or nothing for a package. */
  target: string | undefined
  at: Position
}

/** A source file, read and scanned once however many rules look at it. */
export interface Source {
  /** Path from the repository root, with forward slashes. */
  path: string
  absolutePath: string
  readonly text: string
  readonly imports: Import[]
}

export interface Folder {
  path: string
  absolutePath: string
  /** Names of the source files directly in it. */
  files: string[]
}

export interface Repository {
  sources: Source[]
  folders: Folder[]
  /** Every file, whatever its type. */
  paths: Map<string, string>
}

const SOURCE_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.mts', '.ts', '.tsx', '.vue'])

export const isSourceFile = (path: string): boolean => SOURCE_EXTENSIONS.has(extname(path))

/** Packages that import their own sources as `#name/`, and those whose tests are `#name-tests/`. */
const WITH_SOURCE_ALIAS = ['cli', 'core', 'fig', 'mcp', 'vue']
const WITH_TESTS_ALIAS = ['core', 'dom-css', 'fig', 'vue']

/** Where the import aliases lead. */
const ALIASES: Record<string, string> = {
  '@/': 'src/',
  ...Object.fromEntries([
    ...WITH_SOURCE_ALIAS.map((name) => [`#${name}/`, `packages/${name}/src/`]),
    ...WITH_TESTS_ALIAS.map((name) => [`#${name}-tests/`, `packages/${name}/tests/`])
  ])
}

/** The folder whose files may use a package's own alias, which for most is the whole package. */
export function homeOfAlias(specifier: string): string | undefined {
  const alias = Object.keys(ALIASES).find((start) => specifier.startsWith(start))
  if (!alias?.startsWith('#')) return undefined
  // The tests of the MCP server import its sources by path.
  return alias === '#mcp/' ? ALIASES[alias] : ALIASES[alias].replace(/src\/$/, '')
}

/** Static imports and re-exports that start a line, and dynamic imports wherever they are. */
const IMPORT =
  /^\s*(?:import|export)\s+(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm

export function positionIn(text: string, offset: number): Position {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1
  return { line: text.slice(0, lineStart).split('\n').length, column: offset - lineStart }
}

function targetOf(importer: string, specifier: string): string | undefined {
  if (specifier.startsWith('.')) return join(dirname(importer), specifier)
  const alias = Object.keys(ALIASES).find((prefix) => specifier.startsWith(prefix))
  return alias && specifier.replace(alias, ALIASES[alias] ?? '')
}

function importsIn(path: string, text: string): Import[] {
  return Array.from(text.matchAll(IMPORT), (match) => {
    const specifier = match[1] ?? match[2] ?? ''
    // The match may begin with the blank lines before the statement.
    const start = match.index + match[0].search(/\S/)
    return { specifier, target: targetOf(path, specifier), at: positionIn(text, start) }
  })
}

function openSource(path: string, absolutePath: string): Source {
  let text: string | undefined
  let imports: Import[] | undefined
  return {
    path,
    absolutePath,
    get text() {
      return (text ??= readFileSync(absolutePath, 'utf8'))
    },
    get imports() {
      return (imports ??= importsIn(path, this.text))
    }
  }
}

const scanned = new WeakMap<TreeNode, Repository>()

/** Steiger's tree as the lists the rules go through; the same root is only scanned once. */
export function repositoryOf(root: TreeNode): Repository {
  const known = scanned.get(root)
  if (known) return known

  const repository: Repository = { sources: [], folders: [], paths: new Map() }
  const pathOf = (node: TreeNode): string => relative(root.path, node.path).split(sep).join('/')
  const visit = (node: TreeNode): void => {
    const path = pathOf(node)
    if (node.type === 'file') {
      repository.paths.set(path, node.path)
      if (isSourceFile(path)) repository.sources.push(openSource(path, node.path))
      return
    }
    const children = node.children ?? []
    const files = children
      .filter((child) => child.type === 'file' && isSourceFile(child.path))
      .map((child) => child.path.slice(node.path.length + 1))
    repository.folders.push({ path, absolutePath: node.path, files })
    children.forEach(visit)
  }
  visit(root)
  scanned.set(root, repository)
  return repository
}
