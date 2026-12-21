import type { TreeEdit } from './edits'

/**
 * Tree edits as text. Each hunk opens with a header naming a layer by its path, for reading,
 * and by its ID, which locates it; an update lists the attributes it takes (`-`) and gives
 * (`+`), an addition the JSX to render:
 *
 *   @@ /Menu #4:1
 *   -gap={8}
 *   +gap={12}
 *   @@ /Menu/Logo #4:2 moved to 1
 *   @@ /Menu/Old link #4:7 removed
 *   @@ /Menu/Help added to #4:1 at 2
 *   +<Text name="Help" size={14}>Help</Text>
 */
export function printPatch(edits: readonly TreeEdit[]): string {
  return edits.flatMap(printHunk).join('\n')
}

const prefixed = (marker: '-' | '+', lines: readonly string[]) => lines.map((line) => marker + line)

function printHunk(edit: TreeEdit): string[] {
  if (edit.kind === 'add') {
    const header = `@@ ${edit.path} added to #${edit.parentId} at ${edit.index}`
    return [header, ...prefixed('+', edit.jsx.split('\n'))]
  }
  const header = `@@ ${edit.path} #${edit.id}`
  if (edit.kind === 'remove') return [`${header} removed`]
  if (edit.kind === 'move') return [`${header} moved to ${edit.index}`]
  return [header, ...prefixed('-', edit.removed), ...prefixed('+', edit.added)]
}

/** The path is greedy, so a layer's name may itself end like a header. */
const HEADER =
  /^@@ (?<path>.*) (?:added to #(?<parentId>\S+) at (?<at>\d+)|#(?<id>\S+)(?:(?<gone> removed)| moved to (?<to>\d+))?)$/

function readHeader(line: string): TreeEdit | undefined {
  const parts: Partial<Record<string, string>> | undefined = HEADER.exec(line)?.groups
  if (!parts) return undefined
  const { path = '', id, parentId, at, to, gone } = parts
  if (parentId) return { kind: 'add', path, parentId, index: Number(at), jsx: '' }
  if (!id) return undefined
  if (gone) return { kind: 'remove', path, id }
  if (to) return { kind: 'move', path, id, index: Number(to) }
  return { kind: 'update', path, id, removed: [], added: [] }
}

/** Adds a body line to the hunk it follows; false when that hunk takes no such line. */
function readBody(edit: TreeEdit | undefined, line: string): boolean {
  const text = line.slice(1)
  if (edit?.kind === 'add' && line.startsWith('+')) {
    edit.jsx += edit.jsx ? `\n${text}` : text
    return true
  }
  if (edit?.kind !== 'update' || !/^[-+]/.test(line)) return false
  const side = line.startsWith('-') ? edit.removed : edit.added
  side.push(text)
  return true
}

/** Reads back what `printPatch` writes; throws naming the first line it cannot read. */
export function parsePatch(text: string): TreeEdit[] {
  const edits: TreeEdit[] = []
  for (const [at, line] of text.split(/\r?\n|\r$/).entries()) {
    if (!line.trim()) continue
    if (line.startsWith('@@ ')) {
      const edit = readHeader(line)
      if (!edit) throw new Error(`Line ${at + 1}: unrecognized hunk header: ${line}`)
      edits.push(edit)
    } else if (!readBody(edits.at(-1), line)) {
      throw new Error(`Line ${at + 1}: unexpected line: ${line}`)
    }
  }
  return edits
}
