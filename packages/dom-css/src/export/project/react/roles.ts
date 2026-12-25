import { isFlag } from '#dom-css/export/markup-text'
import { reactName, startingName, styleObject } from '#dom-css/export/react-attributes'

import { es } from '@kalka/emit'

import { everyNode } from '../nodes'
import type { ProjectComponent, ProjectElement, ProjectProp } from '../types'

/** The attribute of an element that a value is for. */
export interface AttributeRole {
  tag: string
  name: string
}

/** Attributes that React's types want a number for. */
const NUMBERS = new Set(
  'tabindex colspan rowspan maxlength minlength size rows cols span start'.split(' ')
)
const NUMBER = /^-?\d{1,9}$/

/** Attributes whose type is any string. The others may be one of a few words. */
const ANY_STRING = new Set(
  (
    'class id title name href src srcset sizes alt value placeholder for action target rel ' +
    'datetime label content d points viewbox transform cite pattern accept poster'
  ).split(' ')
)

/** A tag with a hyphen is an element of its own making, which React passes attributes as they are. */
export const isCustom = (tag: string) => tag.includes('-')

/** The name React has for an attribute. */
export function attributeName({ tag, name }: AttributeRole): string {
  if (isCustom(tag)) return name === 'class' ? 'className' : name
  return reactName(startingName(tag, name))
}

/** Whether a value is only there or not, rather than words. */
const isOn = ({ name }: AttributeRole, value: string) =>
  // `popover` says which kind it is, and an empty one is the usual kind.
  value === '' && name !== 'popover' && isFlag(name)

/** The words of an attribute as the value React takes for it. */
export function valueFor(role: AttributeRole | undefined, value: string): es.SyntaxNode {
  if (!role) return es.string(value)
  if (role.name === 'style') return styleValue(value)
  if (isOn(role, value)) return es.parseExpression('true')
  if (NUMBERS.has(role.name) && NUMBER.test(value)) return es.number(Number(value))
  return es.string(value)
}

/** A style object. React's types know no custom properties, so one with some is told to be right. */
function styleValue(css: string): es.SyntaxNode {
  const expression = styleObject(css, { keepsImportant: true })
  if (!/(?:^|;)\s*--/.test(css)) return expression
  return { type: 'TSAsExpression', expression, typeAnnotation: es.parseType('CSSProperties') }
}

/** What each component does with its props that are for an attribute, by component and prop. */
export class PropRoles {
  readonly #components: ReadonlyMap<string, ProjectComponent>
  readonly #known = new Map<string, AttributeRole | undefined>()

  constructor(components: readonly ProjectComponent[]) {
    this.#components = new Map(components.map((component) => [component.name, component]))
  }

  of(component: string, prop: string): AttributeRole | undefined {
    const key = `${component}.${prop}`
    if (!this.#known.has(key)) {
      this.#known.set(key, undefined)
      this.#known.set(key, this.#find(component, prop))
    }
    return this.#known.get(key)
  }

  #find(component: string, prop: string): AttributeRole | undefined {
    const attributeWith = ({ tag, attributes }: ProjectElement) => {
      const name = Object.keys(attributes).find((own) => isProp(attributes[own], prop))
      return name === undefined ? undefined : { tag, name }
    }
    for (const node of everyNode(this.#components.get(component)?.tree ?? [])) {
      if (node.type === 'element') {
        const role = attributeWith(node)
        if (role) return role
      }
      if (node.type !== 'use') continue
      const passed = Object.keys(node.props).find((name) => isProp(node.props[name], prop))
      const role = passed === undefined ? undefined : this.of(node.component, passed)
      if (role) return role
    }
    return undefined
  }

  /** The type of a prop that takes words, markup or a choice. */
  typeOf(component: string, { name, type, options }: ProjectProp): es.SyntaxNode {
    if (type === 'content') return es.parseType('ReactNode')
    if (type === 'choice') return es.stringUnionType(options ?? [])
    const role = this.of(component, name)
    if (role?.name === 'style') return es.parseType('CSSProperties')
    if (type === 'flag') return es.parseType('boolean')
    if (!role || isCustom(role.tag) || ANY_STRING.has(role.name)) return es.parseType('string')
    // A name with a hyphen, but for ARIA's, is one that React's types have nothing to say about.
    if (role.name.startsWith('data-') || role.name.startsWith('on')) return es.parseType('string')
    return es.parseType(`ComponentProps<'${role.tag}'>['${attributeName(role)}']`)
  }
}

const isProp = (value: unknown, prop: string): boolean =>
  typeof value === 'object' && value !== null && 'prop' in value && value.prop === prop
