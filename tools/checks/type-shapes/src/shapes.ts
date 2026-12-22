import { compact, groupBy } from 'es-toolkit'
import ts from 'typescript'

export interface NamedShape {
  name: string
  file: string
  line: number
  /** The members in a canonical form: two shapes with the same one are the same type. */
  shape: string
}

/** A type as it is written, without its spaces, parentheses and the order of its unions. */
function typeText(type: ts.TypeNode | undefined, source: ts.SourceFile): string {
  if (!type) return 'unknown'
  const write = (inner: ts.TypeNode | undefined) => typeText(inner, source)
  if (ts.isParenthesizedTypeNode(type)) return write(type.type)
  if (ts.isArrayTypeNode(type)) return `${write(type.elementType)}[]`
  if (ts.isUnionTypeNode(type)) return `(${type.types.map(write).sort().join('|')})`
  if (ts.isTypeLiteralNode(type)) return `{${membersOf(type.members, source).join(';')}}`
  if (ts.isTypeReferenceNode(type)) {
    const parameters = type.typeArguments?.map(write).join(',') ?? ''
    return `${type.typeName.getText(source)}<${parameters}>`
  }
  if (ts.isLiteralTypeNode(type)) {
    const { literal } = type
    if (ts.isStringLiteral(literal)) return JSON.stringify(literal.text)
    return ts.isNumericLiteral(literal)
      ? literal.text
      : (ts.tokenToString(literal.kind) ?? 'literal')
  }
  // Every other form counts as the same: a duplicate then has to match on its other members.
  return ts.SyntaxKind[type.kind]
}

function membersOf(members: ts.NodeArray<ts.TypeElement>, source: ts.SourceFile): string[] {
  const texts = members.map((member) => {
    if (ts.isPropertySignature(member)) {
      const { name, questionToken, type } = member
      const isPlain = ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)
      if (!isPlain || !name.text) return undefined
      return `${JSON.stringify(name.text)}${questionToken ? '?' : ''}:${typeText(type, source)}`
    }
    if (ts.isIndexSignatureDeclaration(member)) {
      const keys = member.parameters.map(({ type }) => typeText(type, source))
      return `[${keys.join(',')}]:${typeText(member.type, source)}`
    }
    return undefined
  })
  return compact(texts).sort()
}

/** The interfaces and object types of a file that have at least two comparable members. */
export function shapesIn(file: string, text: string): NamedShape[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest)
  const shapes: NamedShape[] = []
  const add = (node: ts.InterfaceDeclaration | ts.TypeAliasDeclaration, body: ts.TypeElement[]) => {
    const shape = membersOf(ts.factory.createNodeArray(body), source).join(';')
    // The members of a nested object count too.
    if (!shape.includes(';')) return
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
    shapes.push({ name: node.name.text, file, line: line + 1, shape })
  }
  const visit = (node: ts.Node) => {
    if (ts.isInterfaceDeclaration(node)) add(node, [...node.members])
    else if (ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type))
      add(node, [...node.type.members])
    ts.forEachChild(node, visit)
  }
  visit(source)
  return shapes
}

/** Groups of types that have the same shape under different names or in different files. */
export function duplicatesAmong(shapes: NamedShape[]): NamedShape[][] {
  return Object.values(groupBy(shapes, ({ shape }) => shape)).filter((group) => group.length > 1)
}
