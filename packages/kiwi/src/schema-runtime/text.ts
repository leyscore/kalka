import {
  definitionsByName,
  isNativeType,
  quoted,
  SchemaError,
  typeOf,
  type Definition,
  type DefinitionKind,
  type Field,
  type Schema,
  type SchemaPosition
} from './schema'

/** Blank space and comments, a word, a number, a mark, or a character that starts none. */
const PIECE = /((?:\s+|\/\/.*)+)|([A-Za-z_]\w*)|(-?\d+)\b|(\[deprecated\]|\[\]|[={};])|[^]/y

const KEYWORDS = new Map<string, DefinitionKind>([
  ['enum', 'ENUM'],
  ['struct', 'STRUCT'],
  ['message', 'MESSAGE']
])

interface Token extends SchemaPosition {
  text: string
  kind: 'word' | 'number' | 'mark' | 'end'
}

/** Walks schema text one token at a time, always holding the next one. */
class SchemaScanner {
  next: Token
  private readonly piece = new RegExp(PIECE)
  private line = 1
  private lineStart = 0

  constructor(private readonly text: string) {
    this.next = this.scan()
  }

  private scan(): Token {
    for (;;) {
      const at = { line: this.line, column: this.piece.lastIndex - this.lineStart + 1 }
      const found = this.piece.exec(this.text)
      if (!found) return { ...at, text: '', kind: 'end' }
      const [text, gap, word, number, mark] = found
      if (word) return { ...at, text, kind: 'word' }
      if (mark) return { ...at, text, kind: 'mark' }
      if (number) return { ...at, text, kind: 'number' }
      if (!gap) throw new SchemaError(`Syntax error ${quoted(text)}`, at)
      this.countLines(text, found.index)
    }
  }

  private countLines(gap: string, index: number) {
    for (let at = gap.indexOf('\n'); at >= 0; at = gap.indexOf('\n', at + 1)) {
      this.line++
      this.lineStart = index + at + 1
    }
  }

  take(): Token {
    const token = this.next
    this.next = this.scan()
    return token
  }

  /** Takes the next token if it is this mark or keyword. */
  accepts(text: string): boolean {
    if (this.next.text !== text) return false
    this.take()
    return true
  }

  expect(text: string): void {
    if (!this.accepts(text)) this.fail(`"${text}"`)
  }

  expectKind(kind: 'word' | 'number', called: string): Token {
    return this.next.kind === kind ? this.take() : this.fail(called)
  }

  private fail(expected: string): never {
    throw new SchemaError(`Expected ${expected} but found ${quoted(this.next.text)}`, this.next)
  }
}

function parseId(scanner: SchemaScanner): number {
  scanner.expect('=')
  const token = scanner.expectKind('number', 'integer')
  const value = Number(token.text)
  // Rejects what 32 bits cannot hold, and spellings such as 007.
  if (String(value | 0) !== token.text)
    throw new SchemaError(`Invalid integer ${quoted(token.text)}`, token)
  return value
}

function parseField(scanner: SchemaScanner, kind: DefinitionKind, place: number): Field {
  let type: string | null = null
  let isArray = false
  if (kind !== 'ENUM') {
    type = scanner.expectKind('word', 'identifier').text
    isArray = scanner.accepts('[]')
  }
  const { text: name, line, column } = scanner.expectKind('word', 'identifier')
  // A struct writes its fields in order without IDs, so their places stand in for them.
  const value = kind === 'STRUCT' ? place : parseId(scanner)
  const mark = scanner.next
  const isDeprecated = scanner.accepts('[deprecated]')
  if (isDeprecated && kind !== 'MESSAGE') throw new SchemaError('Cannot deprecate this field', mark)
  scanner.expect(';')
  return { name, line, column, type, isArray, isDeprecated, value }
}

function parseDefinition(scanner: SchemaScanner): Definition {
  const keyword = scanner.take()
  const kind = KEYWORDS.get(keyword.text)
  if (!kind) throw new SchemaError(`Unexpected token ${quoted(keyword.text)}`, keyword)
  const { text: name, line, column } = scanner.expectKind('word', 'identifier')
  const fields: Field[] = []
  scanner.expect('{')
  while (!scanner.accepts('}')) fields.push(parseField(scanner, kind, fields.length + 1))
  return { name, line, column, kind, fields }
}

/** Names the codec's object holds besides one for every definition. */
const RESERVED = new Set(['ByteBuffer', 'package'])

function checkNames({ definitions }: Schema): void {
  const seen = new Set<string>()
  for (const definition of definitions) {
    const { name } = definition
    if (RESERVED.has(name))
      throw new SchemaError(`The type name ${quoted(name)} is reserved`, definition)
    if (isNativeType(name) || seen.has(name))
      throw new SchemaError(`The type ${quoted(name)} is defined twice`, definition)
    seen.add(name)
  }
}

/** Checks a struct's or message's fields; Figma's IDs have gaps, so only their order is free. */
function checkFields(definition: Definition, definitions: ReadonlyMap<string, Definition>): void {
  const ids = new Set<number>()
  for (const field of definition.fields) {
    const type = typeOf(field)
    const named = quoted(field.name)
    if (!isNativeType(type) && !definitions.has(type))
      throw new SchemaError(`The type ${quoted(type)} is not defined for field ${named}`, field)
    if (ids.has(field.value))
      throw new SchemaError(`The id for field ${named} is used twice`, field)
    if (field.value <= 0) throw new SchemaError(`The id for field ${named} must be positive`, field)
    ids.add(field.value)
  }
}

/** A struct always writes every field, so one that holds itself could never end. */
function checkNesting(definitions: ReadonlyMap<string, Definition>): void {
  const finite = new Set<Definition>()
  const visit = (type: string, outer: ReadonlySet<Definition>): void => {
    const definition = definitions.get(type)
    if (definition?.kind !== 'STRUCT' || finite.has(definition)) return
    if (outer.has(definition))
      throw new SchemaError(`Recursive nesting of ${quoted(type)} is not allowed`, definition)
    const around = new Set(outer).add(definition)
    for (const field of definition.fields) if (!field.isArray) visit(typeOf(field), around)
    finite.add(definition)
  }
  for (const type of definitions.keys()) visit(type, new Set())
}

/** Reads a schema written in Kiwi's language, or throws a `SchemaError` saying what is wrong. */
export function parseSchema(text: string): Schema {
  const scanner = new SchemaScanner(text)
  let packageName: string | null = null
  if (scanner.accepts('package')) {
    packageName = scanner.expectKind('word', 'identifier').text
    scanner.expect(';')
  }
  const schema: Schema = { package: packageName, definitions: [] }
  while (scanner.next.kind !== 'end') schema.definitions.push(parseDefinition(scanner))

  checkNames(schema)
  const byName = definitionsByName(schema)
  for (const definition of schema.definitions)
    if (definition.kind !== 'ENUM') checkFields(definition, byName)
  checkNesting(byName)
  return schema
}
