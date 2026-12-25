import { babelParse, walk } from 'vue/compiler-sfc'

/** A node of Babel's syntax tree, read without the types of each kind. */
export interface Syntax {
  type: string
  start: number
  end: number
  [field: string]: unknown
}

export function isSyntax(value: unknown): value is Syntax {
  return typeof value === 'object' && value !== null && 'type' in value && 'start' in value
}

/** A field of a node that holds one other node. */
export function inside(node: Syntax | undefined, field: string): Syntax | undefined {
  const value = node?.[field]
  return isSyntax(value) ? value : undefined
}

/** A field of a node that holds a list of nodes. */
export function listed(node: Syntax | undefined, field: string): Syntax[] {
  const value = node?.[field]
  return Array.isArray(value) ? value.filter(isSyntax) : []
}

/** The name an identifier, a key or a tag says. */
export function nameOf(node: Syntax | undefined): string | undefined {
  if (!node) return undefined
  if (node.type === 'JSXMemberExpression') {
    const [object, property] = [nameOf(inside(node, 'object')), nameOf(inside(node, 'property'))]
    return object && property ? `${object}.${property}` : undefined
  }
  if (typeof node.name === 'string') return node.name
  return node.type === 'StringLiteral' && typeof node.value === 'string' ? node.value : undefined
}

/** The statements of a module. Throws where the code has an error. */
export function parseModule(code: string, file: string): Syntax {
  const plugins = /\.(?:tsx|jsx|js)$/.test(file)
    ? (['jsx', 'typescript', 'decorators-legacy'] as const)
    : (['typescript', 'decorators-legacy'] as const)
  const parsed: unknown = babelParse(code, { sourceType: 'module', plugins: [...plugins] }).program
  if (!isSyntax(parsed)) throw new Error(`${file} could not be read.`)
  return parsed
}

/** Visits a node and all in it; `visit` answers false to stay out of one. */
export function visit(
  root: Syntax,
  enter: (node: Syntax, parent: Syntax | undefined) => unknown
): void {
  // The walker is typed for ESTree, and walks any tree of nodes with a `type`.
  const step = {
    enter(this: { skip: () => void }, node: unknown, parent: unknown) {
      if (isSyntax(node) && enter(node, isSyntax(parent) ? parent : undefined) === false)
        this.skip()
    }
  }
  walk(root as Parameters<typeof walk>[0], step as Parameters<typeof walk>[1])
}

/** An expression without the parentheses, `as` and `satisfies` around it. */
export function bare(node: Syntax | undefined): Syntax | undefined {
  let at = node
  while (
    at &&
    /^(?:TSAsExpression|TSSatisfiesExpression|TSNonNullExpression|ParenthesizedExpression)$/.test(
      at.type
    )
  )
    at = inside(at, 'expression')
  return at
}

export type Literal = string | number | boolean

export function literalOf(node: Syntax | undefined): Literal | undefined {
  const value = bare(node)
  if (!value || !/^(?:String|Numeric|Boolean)Literal$/.test(value.type)) return undefined
  const said = value.value
  return typeof said === 'string' || typeof said === 'number' || typeof said === 'boolean'
    ? said
    : undefined
}

/** What the module declares at its top, by name: values, functions, types, and imports. */
export interface ModuleNames {
  values: Map<string, Syntax>
  types: Map<string, Syntax>
  imports: Map<string, { from: string; name: string }>
}

export function moduleNames(program: Syntax): ModuleNames {
  const names: ModuleNames = { values: new Map(), types: new Map(), imports: new Map() }
  for (const statement of listed(program, 'body')) {
    if (statement.type === 'ImportDeclaration') {
      const from = nameOf(inside(statement, 'source'))
      for (const specifier of listed(statement, 'specifiers')) {
        const local = nameOf(inside(specifier, 'local'))
        const imported =
          specifier.type === 'ImportDefaultSpecifier'
            ? 'default'
            : (nameOf(inside(specifier, 'imported')) ?? '*')
        if (local && from) names.imports.set(local, { from, name: imported })
      }
      continue
    }
    const declared = inside(statement, 'declaration') ?? statement
    const name = nameOf(inside(declared, 'id'))
    if (declared.type === 'VariableDeclaration') {
      for (const one of listed(declared, 'declarations')) {
        const variable = nameOf(inside(one, 'id'))
        const value = bare(inside(one, 'init'))
        if (variable && value) names.values.set(variable, value)
      }
    } else if (/^TS(?:Interface|TypeAlias)Declaration$/.test(declared.type)) {
      if (name) names.types.set(name, declared)
    } else if (name) names.values.set(name, declared)
  }
  return names
}
