import { readSFC } from '../catalog'
import {
  bare,
  inside,
  listed,
  moduleNames,
  nameOf,
  parseModule,
  visit,
  type Syntax
} from '../syntax'
import type { Said } from './element'

/** A text of a file of the project. */
export interface Place extends Said {
  file: string
}

export interface Sources {
  read: (file: string) => Promise<string>
  resolve: (from: string, importer: string) => Promise<string | null>
}

/** The module of a file, with each node at its place in the file: a `.vue` keeps its scripts. */
export function moduleOf(code: string, file: string): Syntax {
  if (!file.endsWith('.vue')) return parseModule(code, file)
  // Blanks everything that is not a script, so that places stay those of the file.
  const { spans } = readSFC(code, file)
  let kept = code.replace(/[^\n]/g, ' ')
  for (const { start, end } of spans)
    kept = kept.slice(0, start) + code.slice(start, end) + kept.slice(end)
  return parseModule(kept, 'script.ts')
}

/** The plain texts in an expression: strings, and the fixed parts of templates. */
function saidIn(root: Syntax, code: string): Said[] {
  const said: Said[] = []
  visit(root, (node) => {
    if (node.type === 'StringLiteral')
      said.push({ start: node.start + 1, end: node.end - 1, quote: code[node.start] })
    else if (node.type === 'TemplateElement')
      said.push({ start: node.start, end: node.end, quote: '`' })
    // What it is compared with or keyed by is not what it says.
    return !/^(?:BinaryExpression|ImportDeclaration|TSTypeAnnotation)$/.test(node.type)
  })
  return said
}

const HOPS = 4

/**
 * Every text an expression may take its classes from: its own strings, and those of the values it
 * names, in this file or one it imports from, as a list of variants beside a component is.
 */
export async function textsBehind(
  expressions: readonly Syntax[],
  file: string,
  sources: Sources
): Promise<Place[]> {
  const places: Place[] = []
  const seen = new Set<string>()
  const follow = async (root: Syntax, at: string, hops: number): Promise<void> => {
    const code = await sources.read(at)
    places.push(...saidIn(root, code).map((said) => ({ ...said, file: at })))
    if (hops === 0) return
    const names = new Set<string>()
    visit(root, (node) => {
      if (node.type === 'Identifier' && typeof node.name === 'string') names.add(node.name)
    })
    for (const name of names) await followName(name, at, hops - 1)
  }
  const followName = async (name: string, at: string, hops: number): Promise<void> => {
    if (seen.has(`${at}#${name}`)) return
    seen.add(`${at}#${name}`)
    const known = moduleNames(moduleOf(await sources.read(at), at))
    const value = known.values.get(name)
    // A function that joins classes says none; one that lists them does, and is short.
    if (value) return follow(value, at, hops)
    const imported = known.imports.get(name)
    const from = imported && (await sources.resolve(imported.from, at))
    if (from && /\.(?:[cm]?[jt]sx?|vue)$/.test(from)) await followName(imported.name, from, hops)
  }
  for (const root of expressions) await follow(root, file, HOPS)
  return places
}

/** The strings and written words of a file that say exactly some words. */
export function textsSaying(code: string, file: string, words: string): Said[] {
  const said: Said[] = []
  visit(moduleOf(code, file), (node) => {
    if (node.type === 'ImportDeclaration') return false
    if (node.type === 'StringLiteral' && node.value === words)
      said.push({
        start: node.start + 1,
        end: node.end - 1,
        ...(code[node.start - 1] === '=' ? { inAttribute: true } : { quote: code[node.start] })
      })
    if (
      node.type === 'JSXText' &&
      typeof node.value === 'string' &&
      oneLine(node.value) === words
    ) {
      const start = node.start + code.slice(node.start, node.end).search(/\S/)
      said.push({ start, end: start + code.slice(start, node.end).trimEnd().length })
    }
    return undefined
  })
  return said
}

/** Words as a page shows them, whose line breaks and runs of spaces are one space. */
export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The property of an object expression with a name. */
export const propertyOf = (object: Syntax, name: string) =>
  listed(object, 'properties').find((one) => nameOf(inside(one, 'key')) === name)

export const valueOf = (property: Syntax | undefined) => bare(inside(property, 'value'))
