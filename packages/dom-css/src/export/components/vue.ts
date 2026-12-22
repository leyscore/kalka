import { HEADING_RESET } from '#dom-css/behaviours/reset'
import { stateStylesToCSS } from '#dom-css/behaviours/states/css'
import { propAttribute } from '#dom-css/behaviours/states/names'
import { claimName } from '#dom-css/names'
import dedent from 'dedent'
import { compact } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'
import { camelCase, upperFirst } from 'es-toolkit/string'

import { es, vue } from '@kalka/emit'

import { styleToCSS } from '../sharing'
import { moduleNode, objectNode, valueNode } from '../source'
import { progressWidth } from './fields'
import { kindSpec, primitivePart, type GeneratedKind } from './kinds'
import { ICONIFY, isOpenState, MarkupWriter } from './markup'
import {
  propsOf,
  valueOf,
  type ComponentElement,
  type ComponentGenerator,
  type ComponentModel,
  type ComponentUse,
  type ControlValue,
  type IconUse
} from './types'

const { attribute, bound, element } = vue

/** Binds an attribute to a variable of the script. */
const boundTo = (name: string, variable: string) => bound(name, es.identifier(variable))

/** Reka's component for a part, which goes by one name: `SwitchThumb`, `RadioGroupItem`. */
function rekaPart(kind: GeneratedKind, part: string | null): string | null {
  // Of all its primitives, only this one is a single component.
  if (kind === 'toggle') return part === 'root' ? 'Toggle' : null
  const name = primitivePart(kind, part)
  return name && `${kindSpec(kind).primitive ?? ''}${name}`
}

/** What a root has in every use: one choice at a time, which in an accordion can be none. */
const FIXED: Partial<Record<GeneratedKind, vue.VueAttribute[]>> = {
  toggleGroup: [attribute('type', 'single')],
  accordion: [attribute('type', 'single'), bound('collapsible', valueNode(true))]
}

const NUMBER_ATTRIBUTES = ['min', 'max', 'step'] as const

const SLIDER_VALUES = es.parseModule(dedent`
  const $values = computed({
    get: () => [$model.value],
    set: (next: number[] | undefined) => {
      $model.value = next?.[0] ?? $model.value
    }
  })
`)
const MODEL = es.parseModule('const $model = defineModel<$Type>($name, { default: $default })')
const MODEL_WITHOUT_DEFAULT = es.parseModule('const $model = defineModel<$Type>($name)')
const PROPS = es.parseModule('defineProps<$Props>()')
const PROPS_WITH_DEFAULTS = es.parseModule('withDefaults(defineProps<$Props>(), $defaults)')

/** The type a value has in the script. */
function valueType(value: ControlValue): es.SyntaxNode {
  if (value.type === 'choice') return es.stringUnionType(value.options)
  return es.parseType({ flag: 'boolean', number: 'number', text: 'string' }[value.type])
}

/** The template of a component, and the script that goes with it. */
class VueMarkup extends MarkupWriter<vue.VueNode> {
  /** Names that the script has given out. */
  readonly #taken: Set<string>
  readonly #reka = new Set<string>()
  /** Values of controls inside, which the design draws on and which can still be changed. */
  readonly #innerValues: string[] = []
  /** A slider's value as the list Reka wants it in. */
  readonly #sliderValues: string | undefined

  constructor(component: ComponentModel) {
    super(component)
    const { kind, value, props } = component
    const names = props.map(({ name }) => name)
    this.#taken = new Set(compact(['disabled', value?.name, ...names]))
    if (kind === 'slider') this.#sliderValues = claimName('values', this.#taken)
  }

  #useReka(name: string): string {
    this.#reka.add(name)
    return name
  }

  protected text(text: string) {
    return vue.text(text)
  }

  protected words(prop: string) {
    return vue.interpolation(es.identifier(prop))
  }

  protected icon({ icon }: IconUse, className: string) {
    return element(ICONIFY, [attribute('icon', icon), attribute('class', className)])
  }

  protected use({ component, props, on }: ComponentUse, className: string) {
    const attributes = [
      attribute('class', className),
      ...props.map(({ name, value }) =>
        typeof value === 'string' ? attribute(name, value) : bound(name, valueNode(value))
      )
    ]
    if (on) {
      const variable = claimName(camelCase(component) + upperFirst(on), this.#taken)
      this.#innerValues.push(variable)
      attributes.push(vue.model(es.identifier(variable), on))
    }
    return element(component, attributes)
  }

  protected input(className: string) {
    const { kind, value, disabled } = this.component
    const attributes = [attribute('class', className)]
    if (kind === 'numberField') return element(this.#useReka('NumberFieldInput'), attributes)
    if (value) attributes.push(vue.model(es.identifier(value.name)))
    if (value?.type === 'text' && value.placeholder)
      attributes.push(attribute('placeholder', value.placeholder))
    if (disabled) attributes.push(boundTo('disabled', 'disabled'))
    return element(kindSpec(kind).input?.tag ?? 'input', attributes)
  }

  protected element(node: ComponentElement) {
    const { part, slot, tag } = node
    const { kind } = this.component
    const reka = rekaPart(kind, part)
    if (reka) this.#useReka(reka)
    const children = node.children.map((child) => this.write(child, 0))
    const drawn = element(
      reka ?? (kind === 'button' && part === 'root' ? 'button' : tag),
      this.#attributes(node, reka === null),
      // What is in a slot shows until the caller gives it something else.
      slot ? [element('slot', [attribute('name', slot)], children)] : children
    )
    if (kind !== 'accordionItem' || part !== 'trigger') return drawn
    // Reka has the heading a trigger goes in as an element of its own.
    const style = attribute('style', styleToCSS(HEADING_RESET))
    return element(this.#useReka('AccordionHeader'), [style], [drawn])
  }

  #attributes(node: ComponentElement, native: boolean): vue.VueAttribute[] {
    const { part, value, shownBy, attrs, className } = node
    const { kind } = this.component
    const root = part === 'root'
    return [
      ...(shownBy ? [vue.renderIf(es.identifier(shownBy))] : []),
      ...(root && kind === 'button' ? [attribute('type', 'button')] : []),
      ...(root ? [...(FIXED[kind] ?? []), ...this.#rangeAttributes()] : []),
      ...(part === 'indicator' ? this.#indicatorStyle() : []),
      ...Object.entries(omit(attrs, ['class'])).map(([name, text]) => attribute(name, text)),
      attribute('class', compact([attrs.class, className]).join(' ')),
      ...(value === undefined ? [] : [attribute('value', value)]),
      ...(root ? this.#rootBindings(native) : [])
    ]
  }

  /** The range Reka keeps a number in. A progress bar only takes the end of it. */
  #rangeAttributes(): vue.VueAttribute[] {
    const number = valueOf(this.component, 'number')
    if (!number) return []
    const names = this.component.kind === 'progress' ? (['max'] as const) : NUMBER_ATTRIBUTES
    return names.map((name) => bound(name, es.number(number[name])))
  }

  #indicatorStyle(): vue.VueAttribute[] {
    const number = this.component.kind === 'progress' && valueOf(this.component, 'number')
    const style = number && progressWidth(number, es.identifier(number.name))
    return style ? [bound('style', style)] : []
  }

  #rootBindings(native: boolean): vue.VueAttribute[] {
    const { kind, value, isItem, disabled } = this.component
    const bindings: vue.VueAttribute[] = []
    // A text field's value is that of its input.
    if (value && value.type !== 'text') {
      const variable = es.identifier(this.#sliderValues ?? value.name)
      bindings.push(vue.model(variable, isOpenState(value) ? 'open' : undefined))
    }
    if (isItem) bindings.push(boundTo('value', 'value'))
    if (disabled) {
      if (!native || kind === 'button') bindings.push(boundTo('disabled', 'disabled'))
      // Reka marks its own roots for the state styles.
      if (native) bindings.push(bound('data-disabled', es.parseExpression('disabled || undefined')))
    }
    for (const { name, property } of propsOf(this.component, 'variant'))
      bindings.push(boundTo(propAttribute(property), name))
    return bindings
  }

  /** The script that has everything the template written so far uses. */
  script(): es.SyntaxNode {
    const inner = this.#innerValues.map((name) => `const ${name} = ref(true)`)
    return moduleNode([
      ...this.#imports(),
      ...this.#props(),
      ...this.#value(),
      ...es.parseModule(inner.join('\n')).body
    ])
  }

  #imports(): es.SyntaxNode[] {
    const list = (names: Iterable<string>) => [...names].sort()
    const helpers = compact([
      this.#sliderValues && 'computed',
      this.#innerValues.length > 0 && 'ref'
    ])
    return es.parseModule(
      compact([
        helpers.length > 0 && `import { ${helpers.join(', ')} } from 'vue'`,
        this.usesIcons && `import { Icon as ${ICONIFY} } from '@iconify/vue'`,
        this.#reka.size > 0 && `import { ${list(this.#reka).join(', ')} } from 'reka-ui'`,
        ...list(this.usedComponents).map((name) => `import ${name} from './${name}.vue'`)
      ]).join('\n')
    ).body
  }

  #props(): es.SyntaxNode[] {
    const { isItem, disabled, props } = this.component
    const members: [string, es.SyntaxNode, boolean][] = []
    const defaults: Record<string, es.SyntaxNode> = {}
    // An item has to be told which it is.
    if (isItem) members.push(['value', es.parseType('string'), false])
    const add = (name: string, type: es.SyntaxNode, initial: string | boolean) => {
      members.push([name, type, true])
      defaults[name] = valueNode(initial)
    }
    if (disabled) add('disabled', es.parseType('boolean'), false)
    for (const prop of props) {
      if (prop.type === 'variant') add(prop.name, es.stringUnionType(prop.options), prop.default)
      if (prop.type === 'text') add(prop.name, es.parseType('string'), prop.default)
      if (prop.type === 'boolean') add(prop.name, es.parseType('boolean'), prop.default)
    }
    if (members.length === 0) return []
    const $Props = es.objectType(members)
    if (Object.keys(defaults).length === 0) return es.fill(PROPS, { $Props }).body
    return es.fill(PROPS_WITH_DEFAULTS, { $Props, $defaults: objectNode(defaults) }).body
  }

  #value(): es.SyntaxNode[] {
    const { value } = this.component
    if (!value) return []
    const initial = value.type === 'flag' ? false : value.default
    const $model = es.identifier(value.name)
    const declaration = es.fill(initial === null ? MODEL_WITHOUT_DEFAULT : MODEL, {
      $model,
      $Type: valueType(value),
      $name: es.string(value.name),
      $default: valueNode(initial ?? '')
    }).body
    if (!this.#sliderValues) return declaration
    const $values = es.identifier(this.#sliderValues)
    return [...declaration, ...es.fill(SLIDER_VALUES, { $values, $model }).body]
  }
}

/**
 * Generates a Vue single-file component on Reka UI's primitives, with its state styles scoped to
 * it. Its props are what the design has properties for, and its value is a `v-model`.
 */
export const vueComponent: ComponentGenerator = async (component) => {
  const { name, styles, item, tree, value } = component
  const markup = new VueMarkup(component)
  const template = markup.write(tree, 0)
  const { css: style } = await stateStylesToCSS(styles)
  // Items have a component of their own, in a file of its own.
  const items = item ? (await vueComponent(item)).files : []
  const content = vue.printComponent({ script: markup.script(), template, style })
  return {
    files: [...items, { path: `${name}.vue`, content }],
    entry: { path: `./${name}.vue`, named: false },
    // A model has a prop of its name to start from.
    valueArg: value?.name ?? null
  }
}
