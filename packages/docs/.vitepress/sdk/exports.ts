import path from 'node:path'

import type { ComponentMetaChecker } from 'vue-component-meta'

type Program = NonNullable<ReturnType<ComponentMetaChecker['getProgram']>>
type Checker = ReturnType<Program['getTypeChecker']>
type FileNode = NonNullable<ReturnType<Program['getSourceFile']>>
type ExportSymbol = ReturnType<Checker['getExportsOfModule']>[number]
type Signature = ReturnType<Checker['getSignaturesOfType']>[number]

/** `SymbolFlags.Alias`: a name that stands for one declared in another file. */
const ALIAS = 2_097_152

/** A function of the package, as its page lists it. */
export interface SdkFunction {
  name: string
  description: string
  /** What it takes, in the types its sources use. */
  takes: string
  /** The fields of the object it returns, or the type of anything else. */
  returns: string[]
}

export interface SdkSection {
  title: string
  functions: SdkFunction[]
  /** The names of components, with the file of each from the repository's root. */
  components: Array<{ name: string; source: string }>
}

const onOneLine = (type: string) => type.replaceAll(/\/\*.*?\*\//gs, '').replaceAll(/\s+/g, ' ')

/** `(host, { scale }: Options)` as `host: …, options: Options`: a page needs no destructuring. */
function parametersOf(checker: Checker, signature: Signature): string {
  const written = signature.getDeclaration()?.parameters ?? []
  return Array.from(written, (parameter) => {
    const type = parameter.type
      ? onOneLine(parameter.type.getText())
      : checker.typeToString(checker.getTypeAtLocation(parameter))
    const name = parameter.name.getText()
    const optional = (parameter.questionToken ?? parameter.initializer) ? '?' : ''
    return `${name.startsWith('{') ? 'options' : name}${optional}: ${type}`
  }).join(', ')
}

function returnsOf(checker: Checker, signature: Signature): string[] {
  const type = signature.getReturnType()
  const written = signature.getDeclaration()?.type?.getText()
  if (written) return [onOneLine(written)]
  const fields = type.getProperties()
  const plain = fields.length > 0 && !type.aliasSymbol && type.symbol.name.startsWith('__')
  return plain ? fields.map(({ name }) => name) : [checker.typeToString(type)]
}

/** The comment over an export that starts a part of the index: its first sentence. */
function headingAbove(index: FileNode, statement: FileNode['statements'][number]): string | null {
  const above = index.text.slice(statement.pos, statement.getStart(index, false))
  const comment = /\/\*\*\s*(.+?)\s*\*\//s.exec(above)
  return comment ? comment[1].replaceAll(/\s*\n\s*\*\s*/g, ' ').replace(/[:.].*$/s, '') : null
}

/**
 * What `@kalka/vue` exports, in the parts and the order its index gives them. The descriptions
 * are the comments of the sources, so a page made of this cannot fall behind them.
 */
export function readExports(program: Program, indexFile: string, root: string): SdkSection[] {
  const checker = program.getTypeChecker()
  const index = program.getSourceFile(indexFile)
  if (!index) throw new Error(`${indexFile} is not part of the program`)

  const sections: SdkSection[] = []
  const add = (section: SdkSection, exported: ExportSymbol) => {
    const symbol = exported.flags & ALIAS ? checker.getAliasedSymbol(exported) : exported
    const value = symbol.valueDeclaration ?? symbol.declarations?.[0]
    if (!value) return
    const { name } = exported
    const source = path.relative(root, value.getSourceFile().fileName)
    if (source.endsWith('.vue')) {
      section.components.push({ name, source })
      return
    }
    if (!symbol.valueDeclaration) return
    const type = checker.getTypeOfSymbolAtLocation(symbol, value)
    const [signature] = type.getCallSignatures()
    const description = symbol
      .getDocumentationComment(checker)
      .map(({ text }) => text)
      .join('')
    // One without a word about it is there for the app, and its name says as much as we could.
    if (!signature || !description) return
    section.functions.push({
      name,
      description,
      takes: parametersOf(checker, signature),
      returns: returnsOf(checker, signature)
    })
  }

  for (const statement of index.statements) {
    const title = headingAbove(index, statement)
    if (title || sections.length === 0)
      sections.push({ title: title ?? 'The editor', functions: [], components: [] })
    const section = sections[sections.length - 1]
    const { exportClause, moduleSpecifier } = statement as unknown as {
      exportClause?: {
        elements?: Iterable<{ name: Parameters<Checker['getSymbolAtLocation']>[0] }>
      }
      moduleSpecifier?: Parameters<Checker['getSymbolAtLocation']>[0]
    }
    if (exportClause?.elements) {
      for (const { name } of exportClause.elements) {
        const symbol = checker.getSymbolAtLocation(name)
        if (symbol) add(section, symbol)
      }
    } else if (moduleSpecifier) {
      const module = checker.getSymbolAtLocation(moduleSpecifier)
      if (module) for (const symbol of checker.getExportsOfModule(module)) add(section, symbol)
    }
  }
  return sections
}
