import type { AppComponent, ComponentProp } from '../protocol'
import {
  bare,
  inside,
  listed,
  literalOf,
  nameOf,
  visit,
  type Literal,
  type Syntax
} from '../syntax'
import { patternFallbacks, propsOfType, tidyProps, type FindModule, type Module } from './props'
import { componentName } from './react'

/** What `defineProps` and `withDefaults` are told in a component's script. */
interface Defined {
  type?: Syntax
  object?: Syntax
  fallbacks: Map<string, Literal>
}

function objectLiterals(object: Syntax | undefined): Map<string, Literal> {
  return new Map(
    listed(object, 'properties').flatMap((property) => {
      const name = nameOf(inside(property, 'key'))
      const value = literalOf(inside(property, 'value'))
      return name && value !== undefined ? [[name, value] as const] : []
    })
  )
}

function definedProps(program: Syntax): Defined {
  const defined: Defined = { fallbacks: new Map() }
  visit(program, (node) => {
    // `const { size = 'md' } = defineProps<…>()`
    if (node.type === 'VariableDeclarator' && inside(node, 'id')?.type === 'ObjectPattern') {
      const callee = nameOf(inside(bare(inside(node, 'init')), 'callee'))
      if (callee === 'defineProps') defined.fallbacks = patternFallbacks(inside(node, 'id'))
    }
    if (node.type !== 'CallExpression') return
    const callee = nameOf(inside(node, 'callee'))
    if (callee === 'withDefaults')
      defined.fallbacks = objectLiterals(bare(listed(node, 'arguments').at(1)))
    if (callee !== 'defineProps') return
    const given = inside(node, 'typeParameters') ?? inside(node, 'typeArguments')
    defined.type = listed(given, 'params').at(0)
    defined.object = bare(listed(node, 'arguments').at(0))
  })
  return defined
}

const RUNTIME: Readonly<Record<string, 'flag' | 'text' | 'number'>> = {
  Boolean: 'flag',
  String: 'text',
  Number: 'number'
}

/** `defineProps({ size: { type: String, default: 'md' } })`. */
function runtimeProps(object: Syntax | undefined): ComponentProp[] {
  return listed(object, 'properties').flatMap((property): ComponentProp[] => {
    const name = nameOf(inside(property, 'key'))
    if (!name) return []
    const value = bare(inside(property, 'value'))
    const field = (key: string) =>
      bare(
        inside(
          listed(value, 'properties').find((it) => nameOf(inside(it, 'key')) === key),
          'value'
        )
      )
    const fallback = literalOf(field('default'))
    return [
      {
        name,
        required: literalOf(field('required')) === true,
        kind: RUNTIME[nameOf(field('type') ?? value) ?? ''] ?? 'other',
        ...(fallback !== undefined && { fallback })
      }
    ]
  })
}

/** The component a `.vue` file is. */
export async function vueComponent(
  module: Module,
  find: FindModule,
  template: string
): Promise<AppComponent> {
  const { type, object, fallbacks } = definedProps(module.program)
  const props = type ? await propsOfType(type, module, find) : runtimeProps(object)
  return {
    id: `${module.file}#default`,
    name: componentName('default', module.file),
    file: module.file,
    props: tidyProps(props, fallbacks),
    holdsContent: /<slot(?:\s*\/?>|\s(?![^>]*\bname=))/.test(template)
  }
}
