import type { AppComponent, ComponentProp } from '../protocol'
import { bare, inside, listed, nameOf, visit, type Syntax } from '../syntax'
import { patternFallbacks, propsOfType, tidyProps, type FindModule, type Module } from './props'

const COMPONENT_NAME = /^[A-Z]/

/** The function a component is, inside `forwardRef()` and `memo()`. */
function componentFunction(value: Syntax | undefined): { is: Syntax; call?: Syntax } | null {
  const node = bare(value)
  if (!node) return null
  if (/^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type))
    return { is: node }
  if (node.type !== 'CallExpression') return null
  const callee = inside(node, 'callee')
  const name = nameOf(callee) ?? nameOf(inside(callee, 'property'))
  if (name !== 'forwardRef' && name !== 'memo') return null
  const found = componentFunction(listed(node, 'arguments').at(0))
  return found && { call: found.call ?? node, is: found.is }
}

function drawsSomething(node: Syntax): boolean {
  let draws = false
  visit(node, (at) => {
    if (at.type === 'JSXElement' || at.type === 'JSXFragment') draws = true
    return !draws
  })
  return draws
}

/** What a module exports, by the name it is exported under. */
function exported({ program, names }: Module): Map<string, Syntax> {
  const found = new Map<string, Syntax>()
  const add = (name: string | undefined, local: string | undefined) => {
    const value = local && names.values.get(local)
    if (name && value) found.set(name, value)
  }
  for (const statement of listed(program, 'body')) {
    if (statement.type === 'ExportDefaultDeclaration') {
      const value = bare(inside(statement, 'declaration'))
      if (value?.type === 'Identifier') add('default', nameOf(value))
      else if (value) found.set('default', value)
    } else if (statement.type === 'ExportNamedDeclaration' && !statement.source) {
      for (const one of listed(statement, 'specifiers'))
        add(nameOf(inside(one, 'exported')), nameOf(inside(one, 'local')))
      const declared = inside(statement, 'declaration')
      add(nameOf(inside(declared, 'id')), nameOf(inside(declared, 'id')))
      for (const one of listed(declared, 'declarations'))
        add(nameOf(inside(one, 'id')), nameOf(inside(one, 'id')))
    }
  }
  return found
}

/** The type a component gives its properties: on its parameter, or on `forwardRef<…>`. */
function propsType(module: Module, value: Syntax, call: Syntax | undefined, fn: Syntax) {
  const own = inside(inside(listed(fn, 'params').at(0), 'typeAnnotation'), 'typeAnnotation')
  if (own) return own
  const given = listed(inside(call, 'typeParameters') ?? inside(call, 'typeArguments'), 'params')
  if (given.length > 0) return given.at(-1)
  // `const Card: React.FC<Props> = …`
  for (const statement of listed(module.program, 'body')) {
    const declared = inside(statement, 'declaration') ?? statement
    for (const one of listed(declared, 'declarations')) {
      if (bare(inside(one, 'init')) !== value) continue
      const said = inside(inside(inside(one, 'id'), 'typeAnnotation'), 'typeAnnotation')
      return listed(inside(said, 'typeParameters') ?? inside(said, 'typeArguments'), 'params').at(0)
    }
  }
  return undefined
}

/** Whether a component puts what it is given in it: it names `children`, or passes all it gets. */
function holdsContent(fn: Syntax): boolean {
  let holds = false
  visit(fn, (node, parent) => {
    if (node.type === 'Identifier' && node.name === 'children') holds = true
    if (node.type === 'JSXSpreadAttribute' && parent) {
      const tag = nameOf(inside(parent, 'name')) ?? ''
      const isClosed = parent.selfClosing === true
      // `<Comp {...props} />` holds what it is given, but an input or a picture holds nothing.
      if (isClosed && !/^(?:input|img|hr|br|textarea|svg|path)$/.test(tag)) holds = true
    }
    return !holds
  })
  return holds
}

/** What an exported name of a file named `user-card.tsx` or `UserCard/index.tsx` is called. */
export function componentName(exportedAs: string, file: string): string {
  if (exportedAs !== 'default') return exportedAs
  const parts = file.replace(/\.[^./]+$/, '').split('/')
  const base = parts.at(-1) === 'index' ? (parts.at(-2) ?? 'index') : (parts.at(-1) ?? file)
  return base
    .split(/[^A-Za-z0-9]+/)
    .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
    .join('')
}

/** The components a React module exports. */
export async function reactComponents(module: Module, find: FindModule): Promise<AppComponent[]> {
  const components: AppComponent[] = []
  const seen = new Set<Syntax>()
  for (const [exportedAs, value] of exported(module)) {
    const name = exportedAs === 'default' ? (nameOf(inside(value, 'id')) ?? '') : exportedAs
    const found = componentFunction(value)
    if (!found || seen.has(value) || !drawsSomething(found.is)) continue
    if (name && !COMPONENT_NAME.test(name)) continue
    seen.add(value)
    const type = propsType(module, value, found.call, found.is)
    const props: ComponentProp[] = await propsOfType(type, module, find)
    const pattern = listed(found.is, 'params').at(0)
    components.push({
      id: `${module.file}#${exportedAs}`,
      name: name || componentName(exportedAs, module.file),
      file: module.file,
      props: tidyProps(props, patternFallbacks(pattern)),
      holdsContent: holdsContent(found.is)
    })
  }
  return components
}
