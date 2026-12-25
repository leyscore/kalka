import type { ComponentProp } from '../protocol'
import {
  bare,
  inside,
  listed,
  literalOf,
  nameOf,
  type Literal,
  type ModuleNames,
  type Syntax
} from '../syntax'

/** A module of the project, read. */
export interface Module {
  file: string
  program: Syntax
  names: ModuleNames
}

/** Finds the module an import names, when it is one of the project. */
export type FindModule = (from: string, importer: string) => Promise<Module | null>

/** How deep types that name other types are followed. */
const MAX_DEPTH = 6

const PLAIN: Readonly<Record<string, 'flag' | 'text' | 'number'>> = {
  TSBooleanKeyword: 'flag',
  TSStringKeyword: 'text',
  TSNumberKeyword: 'number'
}

/** A value or a type by its name, wherever in the project it is declared. */
async function declared(
  name: string,
  among: 'values' | 'types',
  module: Module,
  find: FindModule
): Promise<{ node: Syntax; module: Module } | null> {
  const own = module.names[among].get(name)
  if (own) return { node: own, module }
  const imported = module.names.imports.get(name)
  if (!imported) return null
  const other = await find(imported.from, module.file)
  const node = other?.names[among].get(imported.name)
  return other && node ? { node, module: other } : null
}

/** The variants `cva()` is told of, or those of `tv()`, as properties with a list of choices. */
export function variantProps(call: Syntax): ComponentProp[] {
  const settings = listed(call, 'arguments').find((it) => it.type === 'ObjectExpression')
  const field = (of: Syntax | undefined, name: string) =>
    bare(
      inside(
        listed(of, 'properties').find((it) => nameOf(inside(it, 'key')) === name),
        'value'
      )
    )
  const fallbacks = field(settings, 'defaultVariants')
  return listed(field(settings, 'variants'), 'properties').flatMap((variant): ComponentProp[] => {
    const name = nameOf(inside(variant, 'key'))
    const options = listed(bare(inside(variant, 'value')), 'properties').flatMap(
      (option) => nameOf(inside(option, 'key')) ?? []
    )
    if (!name || options.length === 0) return []
    const fallback = literalOf(field(fallbacks, name))
    const said = { name, required: false, ...(fallback !== undefined && { fallback }) }
    return options.every((option) => option === 'true' || option === 'false')
      ? [{ ...said, kind: 'flag' as const }]
      : [{ ...said, kind: 'choice' as const, options }]
  })
}

/** What a type lets someone choose. */
type Choice = { kind: 'choice'; options: string[] } | { kind: 'flag' | 'text' | 'number' | 'other' }

async function choiceOf(
  type: Syntax | undefined,
  module: Module,
  find: FindModule,
  depth = 0
): Promise<Choice> {
  if (!type || depth > MAX_DEPTH) return { kind: 'other' }
  const plain = PLAIN[type.type]
  if (plain) return { kind: plain }
  if (type.type === 'TSLiteralType') {
    const value = literalOf(inside(type, 'literal'))
    return typeof value === 'string' ? { kind: 'choice', options: [value] } : { kind: 'other' }
  }
  if (type.type === 'TSUnionType') {
    const parts = listed(type, 'types').filter(
      (part) => !/^TS(?:Undefined|Null)Keyword$/.test(part.type)
    )
    const choices = await Promise.all(parts.map((part) => choiceOf(part, module, find, depth + 1)))
    if (choices.length === 1) return choices[0]
    const options = choices.flatMap((choice) => (choice.kind === 'choice' ? choice.options : []))
    return choices.every((choice) => choice.kind === 'choice')
      ? { kind: 'choice', options }
      : { kind: choices.some((choice) => choice.kind === 'text') ? 'text' : 'other' }
  }
  if (type.type === 'TSIndexedAccessType') {
    const key = literalOf(inside(inside(type, 'indexType'), 'literal'))
    const props = await propsOfType(inside(type, 'objectType'), module, find, depth + 1)
    const prop = props.find((it) => it.name === key)
    if (!prop) return { kind: 'other' }
    return prop.kind === 'choice' ? { kind: 'choice', options: prop.options } : { kind: prop.kind }
  }
  const name = nameOf(inside(type, 'typeName'))
  if (type.type === 'TSTypeReference' && name) {
    const found = await declared(name, 'types', module, find)
    if (found?.node.type === 'TSTypeAliasDeclaration')
      return choiceOf(inside(found.node, 'typeAnnotation'), found.module, find, depth + 1)
  }
  return { kind: 'other' }
}

async function memberProp(
  member: Syntax,
  module: Module,
  find: FindModule
): Promise<ComponentProp[]> {
  const name = nameOf(inside(member, 'key'))
  if (member.type !== 'TSPropertySignature' || !name) return []
  const type = inside(inside(member, 'typeAnnotation'), 'typeAnnotation')
  return [{ name, required: member.optional !== true, ...(await choiceOf(type, module, find)) }]
}

/** The types `Omit<Props, …>` and the like are made from. */
const WRAPPERS = /^(?:React\.)?(?:PropsWithChildren|Partial|Readonly|Omit|Pick|Required)$/

/** The properties a type declares in the project; those of the browser's elements are left out. */
export async function propsOfType(
  type: Syntax | undefined,
  module: Module,
  find: FindModule,
  depth = 0
): Promise<ComponentProp[]> {
  if (!type || depth > MAX_DEPTH) return []
  const deeper = (next: Syntax | undefined, from = module) =>
    propsOfType(next, from, find, depth + 1)
  if (type.type === 'TSTypeLiteral' || type.type === 'TSInterfaceBody') {
    const members = listed(type, type.type === 'TSTypeLiteral' ? 'members' : 'body')
    return (await Promise.all(members.map((member) => memberProp(member, module, find)))).flat()
  }
  if (type.type === 'TSIntersectionType')
    return (await Promise.all(listed(type, 'types').map((part) => deeper(part)))).flat()
  if (type.type === 'TSTypeAliasDeclaration') return deeper(inside(type, 'typeAnnotation'))
  if (type.type === 'TSInterfaceDeclaration') {
    const parents = await Promise.all(listed(type, 'extends').map((parent) => deeper(parent)))
    return [...parents.flat(), ...(await deeper(inside(type, 'body')))]
  }
  return propsOfNamed(type, module, find, deeper)
}

/** The properties of a type said by its name, such as `ButtonProps` or `Omit<ButtonProps, 'size'>`. */
async function propsOfNamed(
  type: Syntax,
  module: Module,
  find: FindModule,
  deeper: (next: Syntax | undefined, from?: Module) => Promise<ComponentProp[]>
): Promise<ComponentProp[]> {
  const said = inside(type, 'typeName') ?? inside(type, 'expression')
  const name = nameOf(said) ?? qualifiedName(said)
  if (!name) return []
  const given = listed(inside(type, 'typeParameters') ?? inside(type, 'typeArguments'), 'params')
  if (name === 'VariantProps') {
    const variants = nameOf(inside(given.at(0), 'exprName'))
    const found = variants ? await declared(variants, 'values', module, find) : null
    return found?.node.type === 'CallExpression' ? variantProps(found.node) : []
  }
  if (WRAPPERS.test(name)) return deeper(given.at(0))
  const found = await declared(name, 'types', module, find)
  return found ? deeper(found.node, found.module) : []
}

/** `React.ComponentProps` as a type says it. */
function qualifiedName(node: Syntax | undefined): string | undefined {
  if (!node) return undefined
  const [left, right] = [
    inside(node, 'left') ?? inside(node, 'object'),
    inside(node, 'right') ?? inside(node, 'property')
  ].map(nameOf)
  return left && right ? `${left}.${right}` : undefined
}

/** The values a pattern such as `{ size = 'md' }` gives when nothing is said. */
export function patternFallbacks(pattern: Syntax | undefined): Map<string, Literal> {
  const fallbacks = new Map<string, Literal>()
  for (const property of listed(pattern, 'properties')) {
    const name = nameOf(inside(property, 'key'))
    const value = inside(property, 'value')
    const fallback =
      value?.type === 'AssignmentPattern' ? literalOf(inside(value, 'right')) : undefined
    if (name && fallback !== undefined) fallbacks.set(name, fallback)
  }
  return fallbacks
}

/** Properties that place or name an element rather than say what the component is. */
const LEFT_OUT = /^(?:class|className|style|id|key|ref|asChild|as|children)$/

/** One of each property, with what it takes when nothing is said, the ones to set first. */
export function tidyProps(
  props: readonly ComponentProp[],
  fallbacks: ReadonlyMap<string, Literal>
): ComponentProp[] {
  const byName = new Map<string, ComponentProp>()
  for (const prop of props) {
    if (LEFT_OUT.test(prop.name)) continue
    const fallback = fallbacks.get(prop.name) ?? prop.fallback
    byName.set(prop.name, { ...prop, ...(fallback !== undefined && { fallback }) })
  }
  const rank = { choice: 0, text: 1, number: 2, flag: 3, other: 4 }
  return [...byName.values()].sort((a, b) => rank[a.kind] - rank[b.kind])
}
