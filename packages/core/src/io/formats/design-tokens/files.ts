import * as v from 'valibot'

import type { TokenDocument } from './document'

/** A file someone picked, by its path in the folder or archive they picked it from. */
export interface DesignTokenSourceFile {
  path: string
  text: string
}

export type DesignTokenReadIssue =
  | { kind: 'invalid-file'; file: string }
  | { kind: 'missing-file'; file: string; from: string }

const DocumentSchema = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown()))

const fileOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The path of `reference` as a file in `folder` would write it. */
function resolvePath(folder: string, reference: string): string {
  const resolved: string[] = []
  for (const step of `${folder}/${reference}`.split('/')) {
    if (step === '..') resolved.pop()
    else if (step !== '' && step !== '.') resolved.push(step)
  }
  return resolved.join('/')
}

/** The files being read, and which of them something has already read. */
export class TokenFiles {
  readonly issues: DesignTokenReadIssue[] = []
  private readonly documents = new Map<string, TokenDocument>()
  private readonly used = new Set<string>()

  constructor(files: readonly DesignTokenSourceFile[]) {
    for (const { path, text } of files) {
      const parsed = v.safeParse(DocumentSchema, text)
      if (parsed.success) this.documents.set(path, parsed.output)
      else this.issues.push({ kind: 'invalid-file', file: path })
    }
  }

  folderOf(path: string): string {
    return path.slice(0, Math.max(0, path.lastIndexOf('/')))
  }

  /** A file's name without `.tokens`, `.tokens.json`, or `.json`. */
  nameOf(path: string): string {
    return fileOf(path).replace(/\.tokens(\.json)?$|\.json$/i, '')
  }

  use(path: string): void {
    this.used.add(path)
  }

  isUsed(path: string): boolean {
    return this.used.has(path)
  }

  unused(): Array<[path: string, content: TokenDocument]> {
    return [...this.documents].filter(([path]) => !this.isUsed(path))
  }

  /** The file at a path relative to another file's folder, which it uses. */
  beside(from: string, reference: string): TokenDocument | undefined {
    const path = resolvePath(this.folderOf(from), reference)
    this.use(path)
    return this.documents.get(path)
  }

  /**
   * The file a `$ref` in `from` names, which it uses. Files picked without their folders are
   * found by name alone when only one has it.
   */
  open(reference: string, from: string): TokenDocument | undefined {
    const path = this.locate(resolvePath(this.folderOf(from), reference))
    this.use(path)
    const content = this.documents.get(path)
    if (!content) this.issues.push({ kind: 'missing-file', file: path, from })
    return content
  }

  private locate(path: string): string {
    if (this.documents.has(path)) return path
    const namesakes = [...this.documents.keys()].filter(
      (candidate) => fileOf(candidate) === fileOf(path)
    )
    return namesakes.length === 1 ? namesakes[0] : path
  }
}
