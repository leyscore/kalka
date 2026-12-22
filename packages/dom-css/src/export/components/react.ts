import { HEADING_RESET } from '#dom-css/behaviours/reset'
import { stateStylesToCSS } from '#dom-css/behaviours/states/css'
import { propAttribute } from '#dom-css/behaviours/states/names'
import dedent from 'dedent'
import { compact } from 'es-toolkit/array'
import { mapKeys, omit } from 'es-toolkit/object'
import { camelCase, upperFirst } from 'es-toolkit/string'

import { es, jsx } from '@kalka/emit'

import { moduleNode, objectNode, valueNode } from '../source'
import { progressWidth, withinRange } from './fields'
import { kindSpec, primitivePart, type GeneratedKind } from './kinds'
import { ICONIFY, isNativeButton, MarkupWriter, STEPPERS } from './markup'
import {
  propsOf,
  valueOf,
  type ComponentElement,
  type ComponentGenerator,
  type ComponentModel,
  type ComponentUse,
  type GeneratedComponent,
  type IconUse
} from './types'

/** An attribute set to an expression, or to a string or number. */
const attribute = (name: string, value: es.SyntaxNode | string | number): es.SyntaxNode =>
  jsx.attribute(
    name,
    typeof value === 'string'
      ? jsx.stringValue(value)
      : jsx.container(typeof value === 'number' ? es.number(value) : value)
  )

const code = (source: string) => es.parseExpression(source)
const REST = jsx.spread(es.identifier('props'))

/** The class of a layer in the CSS module: `styles.thumb`, or `styles['switch-thumb']`. */
function moduleClass(className: string): es.SyntaxNode {
  const computed = !/^[A-Za-z_$][\w$]*$/.test(className)
  const property = computed ? es.string(className) : es.identifier(className)
  return {
    type: 'MemberExpression',
    object: es.identifier('styles'),
    property,
    computed,
    optional: false
  }
}

/** What the name of Radix's primitive for a kind is in the file, or null when it has none. */
function radixPrimitive(kind: GeneratedKind): { imported: string; local: string } | null {
  const { primitive, rekaOnly } = kindSpec(kind)
  return primitive && !rekaOnly ? { imported: primitive, local: `${primitive}Primitive` } : null
}

/** The component of Radix that draws a part, such as `SwitchPrimitive.Thumb`. */
function radixPart(kind: GeneratedKind, part: string | null): string | null {
  const primitive = radixPrimitive(kind)
  const name = primitive && primitivePart(kind, part)
  return name ? `${primitive.local}.${name}` : null
}

/** The kinds in which one of several can be chosen, which Radix also has for many at a time. */
const SINGLE_CHOICE: Partial<Record<GeneratedKind, { type: string; attributes: es.SyntaxNode[] }>> =
  {
    toggleGroup: { type: 'ToggleGroupSingleProps', attributes: [attribute('type', 'single')] },
    accordion: {
      type: 'AccordionSingleProps',
      attributes: [attribute('type', 'single'), jsx.attribute('collapsible', null)]
    }
  }

const FILTERED_CLASSES = code("$classes.filter(Boolean).join(' ')")
const HEADING_STYLE = objectNode(mapKeys(HEADING_RESET, (_, property) => camelCase(property)))

const either = (left: string, operator: '&&' | '??', right: es.SyntaxNode): es.SyntaxNode =>
  jsx.container({ type: 'LogicalExpression', operator, left: es.identifier(left), right })

/** The prop Radix and React take a value to start from by: `defaultChecked`. */
const startProp = (name: string) => `default${upperFirst(name)}`

class ReactMarkup extends MarkupWriter<es.SyntaxNode> {
  protected text(text: string) {
    return jsx.text(text)
  }

  protected words(prop: string) {
    return jsx.container(es.identifier(prop))
  }

  protected icon({ icon }: IconUse, className: string, depth: number) {
    const attributes = [attribute('icon', icon), attribute('className', moduleClass(className))]
    return jsx.element(ICONIFY, attributes, [], depth)
  }

  protected use({ component, props, on }: ComponentUse, className: string, depth: number) {
    const attributes = [
      attribute('className', moduleClass(className)),
      ...props.map(({ name, value }) => {
        if (typeof value === 'string') return attribute(name, value)
        return value ? jsx.attribute(name, null) : attribute(name, jsx.literal(false))
      }),
      ...(on ? [jsx.attribute(startProp(on), null)] : [])
    ]
    return jsx.element(component, attributes, [], depth)
  }

  /**
   * A native input. A number's belongs to the field, which settles it within the range; a text's
   * is what the component is for, so it is what gets the caller's props.
   */
  protected input(className: string, depth: number) {
    const number = valueOf(this.component, 'number')
    const text = valueOf(this.component, 'text')
    const attributes = number
      ? [
          attribute('type', 'number'),
          attribute('value', code("Number.isNaN(value) ? '' : value")),
          attribute('onChange', code('(event) => setValue(event.target.valueAsNumber)')),
          attribute('onBlur', code('() => commit(value)')),
          attribute('min', number.min),
          attribute('max', number.max),
          attribute('step', number.step),
          attribute('disabled', es.identifier('disabled'))
        ]
      : [
          ...(text?.placeholder ? [attribute('placeholder', text.placeholder)] : []),
          ...(text?.default ? [attribute('defaultValue', text.default)] : []),
          REST
        ]
    attributes.push(attribute('className', moduleClass(className)))
    return jsx.element(kindSpec(this.component.kind).input?.tag ?? 'input', attributes, [], depth)
  }

  protected element(element: ComponentElement, depth: number) {
    const { part, slot, shownBy } = element
    const { kind } = this.component
    // Radix has the heading an accordion's trigger goes in as an element of its own.
    const headed = kind === 'accordionItem' && part === 'trigger'
    const at = headed ? depth + 1 : depth
    const children = element.children.map((child) => this.write(child, at + 1))
    // A line break around words would show as a space.
    const wordsAlone =
      children.length === 1 && element.children.every(({ type }) => type.startsWith('text'))
    const tag =
      radixPart(kind, part) ?? (isNativeButton(this.component, part) ? 'button' : element.tag)
    let drawn = jsx.element(
      tag,
      this.#attributes(element),
      // The caller's content for a slot, or else the design's.
      slot ? [either(slot, '??', jsx.fragment(children, at + 1))] : children,
      wordsAlone && !slot ? 'inline' : at
    )
    if (headed) {
      const style = attribute('style', HEADING_STYLE)
      drawn = jsx.element('AccordionPrimitive.Header', [style], [drawn], depth)
    }
    return shownBy ? either(shownBy, '&&', drawn) : drawn
  }

  #attributes(element: ComponentElement): es.SyntaxNode[] {
    const { part, value, attrs } = element
    const root = part === 'root'
    return [
      ...(isNativeButton(this.component, part) ? [attribute('type', 'button')] : []),
      ...(root ? this.#rootAttributes() : []),
      ...(value === undefined ? [] : [attribute('value', value)]),
      ...Object.entries(omit(attrs, ['class'])).map(([name, text]) => attribute(name, text)),
      ...this.#partAttributes(part),
      attribute('className', this.#classes(element)),
      ...(root ? this.#stateAttributes() : [])
    ]
  }

  /** What a root starts from, and then the caller's props, which can change any of it. */
  #rootAttributes(): es.SyntaxNode[] {
    const { kind, value } = this.component
    const attributes = [...(SINGLE_CHOICE[kind]?.attributes ?? [])]
    if (value?.type === 'choice' && value.default)
      attributes.push(attribute('defaultValue', value.default))
    if (value?.type === 'number' && kind === 'slider')
      attributes.push(
        attribute('defaultValue', es.array([es.number(value.default)])),
        attribute('min', value.min),
        attribute('max', value.max),
        attribute('step', value.step)
      )
    // Radix refuses a value outside its range, where the indicator would just be full or empty.
    if (value?.type === 'number' && kind === 'progress')
      attributes.push(
        attribute('value', withinRange(es.identifier('value'), value)),
        attribute('max', value.max)
      )
    return value?.type === 'text' ? attributes : [...attributes, REST]
  }

  /** What the state styles look for on the root that nobody else puts there. */
  #stateAttributes(): es.SyntaxNode[] {
    const { kind, disabled } = this.component
    const variants = propsOf(this.component, 'variant')
    const attributes = variants.map(({ name, property }) =>
      attribute(propAttribute(property), es.identifier(name))
    )
    // Radix marks its own roots as disabled.
    if (!disabled || radixPart(kind, 'root')) return attributes
    const flag = kind === 'numberField' ? 'disabled' : 'props.disabled'
    return [attribute('data-disabled', code(`${flag} || undefined`)), ...attributes]
  }

  /** What a part does with a number, where there is no primitive to do it. */
  #partAttributes(part: string | null): es.SyntaxNode[] {
    const { kind } = this.component
    const number = valueOf(this.component, 'number')
    if (!number || !part) return []
    if (kind === 'progress' && part === 'indicator') {
      const style = progressWidth(number, es.identifier('value'))
      return style ? [attribute('style', style)] : []
    }
    const stepper = kind === 'numberField' ? STEPPERS[part] : undefined
    if (!stepper) return []
    return [
      attribute('aria-label', stepper.label),
      attribute('disabled', es.identifier('disabled')),
      attribute('onClick', code(`() => commit(value ${stepper.sign} ${String(number.step)})`))
    ]
  }

  /** An element's classes: the document's own, the module's, and on the root the caller's. */
  #classes({ attrs, className, part }: ComponentElement): es.SyntaxNode {
    const classes = compact([
      attrs.class && es.string(attrs.class),
      moduleClass(className),
      part === 'root' && code('props.className')
    ])
    return classes.length > 1
      ? es.fill(FILTERED_CLASSES, { $classes: es.array(classes) })
      : classes[0]
  }

  /** The imports of what the markup written so far uses. */
  imports(): es.SyntaxNode[] {
    const radix = radixPrimitive(this.component.kind)
    return es.parseModule(
      compact([
        this.usesIcons && `import { Icon as ${ICONIFY} } from '@iconify/react'`,
        radix && `import { ${radix.imported} as ${radix.local} } from 'radix-ui'`,
        ...[...this.usedComponents].sort().map((name) => `import { ${name} } from './${name}'`)
      ]).join('\n')
    ).body
  }
}

/** The props a component passes on to its root, or to its input, as the source of a type. */
function passedProps({ kind, tree }: ComponentModel): string {
  if (kind === 'button' || kind === 'plain')
    return `ComponentProps<'${kind === 'button' ? 'button' : tree.tag}'>`
  if (kind === 'textField') return "ComponentProps<'input'>"
  if (kind === 'textarea') return "ComponentProps<'textarea'>"
  if (kind === 'numberField')
    return "Omit<ComponentProps<'div'>, 'defaultValue' | 'onChange'> & { defaultValue?: number; onValueChange?: (value: number) => void; disabled?: boolean }"
  if (kind === 'progress')
    return "Omit<ComponentProps<typeof ProgressPrimitive.Root>, 'value'> & { value?: number }"
  // The root's own props are a union with the ones for many choices, which no one choice fits.
  const single = SINGLE_CHOICE[kind]
  if (single) return `Omit<${radixPrimitive(kind)?.local}.${single.type}, 'type'>`
  return `ComponentProps<typeof ${radixPart(kind, 'root')}>`
}

/** The type of the component's props: what it passes on, and what it takes from the design. */
function propsType(component: ComponentModel): es.SyntaxNode {
  const passed = es.parseType(passedProps(component))
  if (component.props.length === 0) return passed
  const own = component.props.map((prop): [string, es.SyntaxNode, boolean] => {
    if (prop.type === 'variant') return [prop.name, es.stringUnionType(prop.options), true]
    const type = { text: 'string', boolean: 'boolean', slot: 'ReactNode' }[prop.type]
    return [prop.name, es.parseType(type), true]
  })
  return { type: 'TSIntersectionType', types: [passed, es.objectType(own)] }
}

/** The props the component reads itself, with their defaults, so that they are not passed on. */
function ownParameters(component: ComponentModel): [string, es.SyntaxNode?][] {
  const number = valueOf(component, 'number')
  const parameters: [string, es.SyntaxNode?][] = []
  if (number && component.kind === 'progress') parameters.push(['value', es.number(number.default)])
  if (number && component.kind === 'numberField')
    parameters.push(['defaultValue', es.number(number.default)], ['onValueChange'], ['disabled'])
  for (const prop of component.props)
    parameters.push(prop.type === 'slot' ? [prop.name] : [prop.name, valueNode(prop.default)])
  return parameters
}

/** `props`, or `{ size = 'Small', ...props }` for a component that reads some itself. */
function parameter(component: ComponentModel): es.SyntaxNode {
  const rest = es.identifier('props')
  const own = ownParameters(component)
  if (own.length === 0) return rest
  const properties = own.map(([name, initial]) => {
    const key = es.identifier(name)
    const value = initial ? { type: 'AssignmentPattern', left: key, right: initial } : key
    return {
      type: 'Property',
      kind: 'init',
      key,
      value,
      computed: false,
      method: false,
      shorthand: true
    }
  })
  return {
    type: 'ObjectPattern',
    properties: [...properties, { type: 'RestElement', argument: rest }]
  }
}

const COMPONENT = es.parseModule(dedent`
  import styles from '$styles'

  export type $Props = $Type

  export function $Name($params: $Props) {
    return $markup
  }
`)

/**
 * A number field keeps what is typed as it is, and settles it within its range when the field is
 * left or a stepper is used, which is when it tells the caller.
 */
const NUMBER_FIELD = es.parseModule(dedent`
  import styles from '$styles'

  export type $Props = $Type

  export function $Name($params: $Props) {
    const [value, setValue] = useState(defaultValue)
    const commit = (next: number) => {
      const settled = Number.isNaN(next) ? $min : Math.min($max, Math.max($min, next))
      setValue(settled)
      onValueChange?.(settled)
    }
    return $markup
  }
`)

/** Imports from React what the component uses of it, types alone as a type import. */
function reactImport(component: ComponentModel): es.SyntaxNode[] {
  const types = compact([
    !SINGLE_CHOICE[component.kind] && 'ComponentProps',
    propsOf(component, 'slot').length > 0 && 'ReactNode'
  ])
  if (component.kind === 'numberField') {
    const names = ['useState', ...types.map((name) => `type ${name}`)]
    return es.parseModule(`import { ${names.join(', ')} } from 'react'`).body
  }
  if (types.length === 0) return []
  return es.parseModule(`import type { ${types.join(', ')} } from 'react'`).body
}

/**
 * The prop a story sets the value with. It is the one to start from, so that a play function can
 * still change the value; only a progress bar has nothing else that would.
 */
function valueArg({
  kind,
  value
}: ComponentModel): Pick<GeneratedComponent, 'valueArg' | 'valueList'> {
  if (!value || kind === 'progress') return { valueArg: value?.name ?? null }
  const arg = { valueArg: startProp(value.name) }
  return kind === 'slider' ? { ...arg, valueList: true } : arg
}

/**
 * Generates a React component on Radix UI's primitives, with its state styles in a CSS module.
 * It takes the props of the primitive's root, and those that the design has properties for.
 */
export const reactComponent: ComponentGenerator = async (component) => {
  const { name, styles, item, tree } = component
  const markup = new ReactMarkup(component)
  const body = markup.write(tree, 1)
  const number = component.kind === 'numberField' ? valueOf(component, 'number') : undefined
  const [stylesImport, ...declarations] = es.fill(number ? NUMBER_FIELD : COMPONENT, {
    $styles: es.string(`./${name}.module.css`),
    $Props: es.identifier(`${name}Props`),
    $Type: propsType(component),
    $Name: es.identifier(name),
    $params: parameter(component),
    $markup: body,
    $min: es.number(number?.min ?? 0),
    $max: es.number(number?.max ?? 0)
  }).body
  const program = moduleNode([
    ...reactImport(component),
    ...markup.imports(),
    stylesImport,
    ...declarations
  ])
  // Items have a component of their own, in files of its own.
  const items = item ? (await reactComponent(item)).files : []
  const { css } = await stateStylesToCSS(styles)
  return {
    files: [
      ...items,
      { path: `${name}.tsx`, content: `${jsx.printModule(program)}\n` },
      { path: `${name}.module.css`, content: css }
    ],
    entry: { path: `./${name}`, named: true },
    ...valueArg(component)
  }
}
