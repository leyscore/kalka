import { globSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

import { groupBy } from 'es-toolkit'

import { readSFC } from '../catalog'
import type { Refusal, SourceChange, WriteAnswer } from '../protocol'
import type { ProjectServer } from '../serve/server'
import { inside } from '../syntax'
import { classEdits } from './classes'
import { edited, firstChange, type Edit } from './edits'
import { elementAt, type CodeElement, type Said } from './element'
import { LEFT_OUT_FOLDER } from './sheets'
import { ruleEdits, type Declaration } from './styles'
import { oneLine, propertyOf, textsSaying, type Sources } from './texts'

type FileEdit = Edit & { file: string }
interface Version {
  file: string
  before: string
  after: string
}

class RefusedError extends Error {
  override name = 'RefusedError'

  readonly reason: Refusal

  constructor(reason: Refusal) {
    super(reason)
    this.reason = reason
  }
}

/** Writes changes made on the canvas into the files of a project, and puts them back. */
export class SourceWriter {
  private readonly written: Version[][] = []

  constructor(
    private readonly root: string,
    private readonly server: Pick<ProjectServer, 'marks' | 'resolve' | 'refresh'>
  ) {}

  async write(changes: readonly SourceChange[]): Promise<WriteAnswer> {
    const files = new Map<string, Promise<string>>()
    const read = (file: string) => {
      const known = files.get(file) ?? readFile(join(this.root, file), 'utf8')
      files.set(file, known)
      return known
    }
    const sources: Sources = { read, resolve: this.server.resolve }
    try {
      const edits: FileEdit[] = []
      for (const change of changes) edits.push(...(await this.editsOf(change, sources)))
      const versions: Version[] = []
      for (const [file, own] of Object.entries(groupBy(edits, (edit) => edit.file))) {
        const before = await read(file)
        const after = edited(before, combined(own))
        if (after !== before) versions.push({ file, before, after })
      }
      if (versions.length === 0) return { refused: 'computed' }
      await this.put(versions, 'after')
      return {
        id: this.written.push(versions) - 1,
        lines: versions.map(({ file, before, after }) => ({ file, ...firstChange(before, after) }))
      }
    } catch (error) {
      if (error instanceof RefusedError) return { refused: error.reason }
      throw error
    }
  }

  /** Puts files back to how they were before a change, or as it left them. */
  async swap(id: number, to: 'before' | 'after'): Promise<boolean> {
    const versions = this.written.at(id)
    if (!versions) return false
    const from = to === 'before' ? 'after' : 'before'
    const now = await Promise.all(
      versions.map(({ file }) => readFile(join(this.root, file), 'utf8').catch(() => null))
    )
    // Someone wrote in a file since: what they wrote is theirs.
    if (versions.some((version, at) => now[at] !== version[from])) return false
    await this.put(versions, to)
    return true
  }

  private async put(versions: readonly Version[], to: 'before' | 'after') {
    await Promise.all(
      versions.map((version) => writeFile(join(this.root, version.file), version[to]))
    )
    this.server.refresh()
  }

  /** The places an element comes from, the file of the component on the canvas first. */
  private async placesOf({ marks, component }: SourceChange, sources: Sources) {
    const own = component.replace(/#.*$/, '')
    const places = marks.flatMap((mark) => this.server.marks.place(mark) ?? [])
    if (places.length === 0) throw new RefusedError('outdated')
    const ordered = [
      ...places.filter(({ file }) => file === own),
      ...places.filter(({ file }) => file !== own)
    ]
    const found: { file: string; element: CodeElement }[] = []
    for (const { file, start, code } of ordered) {
      if ((await sources.read(file)) !== code) throw new RefusedError('outdated')
      const element = elementAt(code, file, start)
      if (element) found.push({ file, element })
    }
    return found
  }

  private async editsOf(change: SourceChange, sources: Sources): Promise<FileEdit[]> {
    const places = await this.placesOf(change, sources)
    const edits: FileEdit[] = []
    const { utilities, declarations, words } = change
    if (words) edits.push(...(await wordEdits(places, words, change.component, sources)))
    // What a rule of the project says is changed there; the rest by the element's own classes, or
    // its own style in a project without utilities.
    const inRule =
      change.rule && declarations
        ? await this.sheetEdits(places, change.rule, declarations, sources)
        : null
    if (inRule) edits.push(...inRule)
    else if (utilities) edits.push(...(await utilityEdits(places, utilities, change, sources)))
    else if (declarations) {
      const inPlace = await styleEdits(places, declarations, sources)
      if (!inPlace) throw new RefusedError('computed')
      edits.push(...inPlace)
    }
    return edits
  }

  /** The edits of a rule, in the first sheet that has it: the component's own, then others. */
  private async sheetEdits(
    places: readonly { file: string }[],
    selector: string,
    declarations: readonly Declaration[],
    sources: Sources
  ): Promise<FileEdit[] | null> {
    const own = places.map(({ file }) => file)
    const folders = new Set(own.map((file) => dirname(file)))
    const sheets = globSync('**/*.{css,scss,less,pcss,postcss,vue}', {
      cwd: this.root,
      exclude: (name) => LEFT_OUT_FOLDER.test(name)
    }).map((file) => relative('.', file).split(sep).join('/'))
    const nearness = (file: string) => {
      if (own.includes(file)) return 0
      if (folders.has(dirname(file))) return 1
      return file.endsWith('.vue') ? 3 : 2
    }
    for (const file of sheets.toSorted((one, other) => nearness(one) - nearness(other))) {
      const code = await sources.read(file)
      const spans = file.endsWith('.vue')
        ? readSFC(code, file).styles
        : [{ start: 0, end: code.length }]
      for (const { start, end } of spans) {
        const edits = ruleEdits(code.slice(start, end), selector, declarations)
        if (edits)
          return edits.map((edit) => ({
            file,
            start: edit.start + start,
            end: edit.end + start,
            text: edit.text
          }))
      }
    }
    return null
  }
}

/** Edits of one file in one go; two that add at the same place follow each other. */
function combined(edits: readonly Edit[]): Edit[] {
  const byPlace = groupBy(edits, ({ start, end }) => `${start}-${end}`)
  return Object.values(byPlace).map((same) =>
    same[0].start === same[0].end
      ? { ...same[0], text: same.map(({ text }) => text).join('') }
      : same[same.length - 1]
  )
}

type Places = readonly { file: string; element: CodeElement }[]

async function utilityEdits(
  places: Places,
  utilities: NonNullable<SourceChange['utilities']>,
  change: SourceChange,
  sources: Sources
) {
  const drawn = new Set(change.classes)
  for (const { file, element } of places) {
    const edits = await classEdits(element, file, utilities, drawn, sources)
    if (edits) return edits
  }
  throw new RefusedError('computed')
}

async function wordEdits(
  places: Places,
  { from, to }: NonNullable<SourceChange['words']>,
  component: string,
  sources: Sources
): Promise<FileEdit[]> {
  const put = (file: string, said: Said): FileEdit[] => [
    { file, start: said.start, end: said.end, text: writtenAs(to, said, file.endsWith('.vue')) }
  ]
  const words = oneLine(from)
  for (const { file, element } of places) {
    const code = await sources.read(file)
    const own = element.words.filter(({ start, end }) => oneLine(code.slice(start, end)) === words)
    if (own.length === 1) return put(file, own[0])
  }
  // Words given to the element from elsewhere in its files: a list, a default, a property.
  const own = component.replace(/#.*$/, '')
  for (const file of new Set([own, ...places.map((place) => place.file)])) {
    const code = await sources.read(file)
    const said = textsSaying(code, file, from)
    if (said.length === 1) return put(file, said[0])
    if (file.endsWith('.vue')) {
      const attributes = [...code.matchAll(/=(["'])(.*?)\1/g)].filter(([, , text]) => text === from)
      if (said.length === 0 && attributes.length === 1) {
        const start = attributes[0].index + 2
        return put(file, { start, end: start + from.length, inAttribute: true })
      }
    }
  }
  throw new RefusedError('computed')
}

/**
 * Words as the place they go to says them: a string, or markup, where a brace starts an expression
 * in JSX and two of them do in Vue.
 */
function writtenAs(text: string, { quote, inAttribute }: Said, isVue: boolean): string {
  if (quote)
    return text.replace(/\\/g, '\\\\').replaceAll(quote, `\\${quote}`).replace(/\n/g, '\\n')
  const safe = text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  if (inAttribute) return safe.replace(/"/g, '&quot;')
  return isVue
    ? safe.replace(/\{\{/g, '&#123;&#123;')
    : safe.replace(/>/g, '&gt;').replace(/[{}]/g, (brace) => (brace === '{' ? '&#123;' : '&#125;'))
}

/** Declarations as the element's own `style`, for one no rule of the project names. */
async function styleEdits(
  places: Places,
  declarations: readonly Declaration[],
  sources: Sources
): Promise<FileEdit[] | null> {
  for (const { file, element } of places) {
    const code = await sources.read(file)
    const edits = element.isVue
      ? templateStyle(element, code, declarations)
      : objectStyle(element, code, declarations)
    if (edits) return edits.map((edit) => ({ ...edit, file }))
  }
  return null
}

function templateStyle(
  { style, attributesAt }: CodeElement,
  code: string,
  declarations: readonly Declaration[]
): Edit[] | null {
  if (style && !style.said) return null
  const names = new Set(declarations.map(({ name }) => name))
  const kept = style?.said
    ? code
        .slice(style.said.start, style.said.end)
        .split(';')
        .map((one) => one.trim())
        .filter((one) => one && !names.has(one.split(':')[0].trim()))
    : []
  const text = [...kept, ...declarations.map(({ name, value }) => `${name}: ${value}`)]
    .join('; ')
    .replaceAll('"', "'")
  return style?.said
    ? [{ ...style.said, text }]
    : [{ start: attributesAt, end: attributesAt, text: ` style="${text}"` }]
}

function objectStyle(
  { style, attributesAt }: CodeElement,
  code: string,
  declarations: readonly Declaration[]
): Edit[] | null {
  const property = (name: string) =>
    name.startsWith('--')
      ? `'${name}'`
      : name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
  const said = ({ name, value }: Declaration) =>
    `${property(name)}: '${value.replaceAll("'", "\\'")}'`
  if (!style) {
    const text = ` style={{ ${declarations.map(said).join(', ')} }}`
    return [{ start: attributesAt, end: attributesAt, text }]
  }
  const { object } = style
  if (!object) return null
  const edits: Edit[] = []
  const added: string[] = []
  for (const declaration of declarations) {
    const value = inside(
      propertyOf(object, property(declaration.name).replaceAll("'", '')),
      'value'
    )
    if (value)
      edits.push({
        start: value.start,
        end: value.end,
        text: said(declaration).replace(/^[^:]+: /, '')
      })
    else added.push(said(declaration))
  }
  if (added.length > 0) {
    const inner = code.slice(object.start + 1, object.end - 1)
    const at = object.start + 1 + inner.trimEnd().length
    const comma = inner.trim() === '' || inner.trimEnd().endsWith(',') ? '' : ','
    edits.push({
      start: at,
      end: at,
      text: `${comma} ${added.join(', ')}${inner.trim() ? '' : ' '}`
    })
  }
  return edits
}
