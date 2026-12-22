import {
  repositoryOf,
  type Import,
  type Position,
  type Repository,
  type Source,
  type TreeNode
} from './tree.ts'

export interface Violation {
  message: string
  location: { path: string } & Partial<Position>
}

/** A rule in the form Steiger runs. */
export interface ArchitectureRule {
  name: string
  check(root: TreeNode): { diagnostics: Violation[] }
}

export function rule(
  name: string,
  violations: (repository: Repository) => Iterable<Violation>
): ArchitectureRule {
  return {
    name: `kalka/${name}`,
    check: (root) => ({ diagnostics: [...violations(repositoryOf(root))] })
  }
}

/** A rule about where source files may be; `complaint` says what is wrong with a path. */
export function placement(
  name: string,
  complaint: (path: string) => string | undefined
): ArchitectureRule {
  return rule(name, function* ({ sources }) {
    for (const { absolutePath, path } of sources) {
      const message = complaint(path)
      if (message) yield { message, location: { path: absolutePath } }
    }
  })
}

interface Boundary {
  /** The files the boundary holds back. */
  from(path: string): boolean
  /** The imports they may not have. */
  forbids(imported: Import, path: string): boolean
  message: string
}

/** A rule about which modules may import which. */
export function boundary(name: string, { forbids, from, message }: Boundary): ArchitectureRule {
  return rule(name, function* ({ sources }) {
    for (const source of sources) {
      if (!from(source.path)) continue
      for (const imported of source.imports) {
        if (forbids(imported, source.path))
          yield { message, location: { path: source.absolutePath, ...imported.at } }
      }
    }
  })
}

/** A rule about what files contain; `find` gives the offending positions in one of them. */
export function content(
  name: string,
  message: string,
  find: (source: Source) => Iterable<Position>
): ArchitectureRule {
  return rule(name, function* ({ sources }) {
    for (const source of sources) {
      for (const { column, line } of find(source))
        yield { message, location: { path: source.absolutePath, line, column } }
    }
  })
}
