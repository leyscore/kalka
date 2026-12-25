import { isFlag } from '#dom-css/export/markup-text'

import { astro, es } from '@kalka/emit'

import { isBlank } from '../nodes'
import { CHILDREN, type ProjectNode, type ProjectUse, type ProjectValue } from '../types'
import { usualValue } from '../unify'

type AstroNode = astro.AstroNode
type Value = astro.AstroAttribute['value']

const nothing = es.identifier('undefined')

/** `page === 'pricing' ? 'link active' : 'link'`, the usual value being the one for the rest. */
function chosenValue(
  { by, values }: Extract<ProjectValue, { by: string }>,
  written: (value: string | null) => es.SyntaxNode
): es.SyntaxNode {
  const usual = usualValue(values)
  let expression = written(usual)
  for (const [choice, value] of [...values].toReversed()) {
    if (value === usual) continue
    expression = {
      type: 'ConditionalExpression',
      test: {
        type: 'BinaryExpression',
        operator: '===',
        left: es.identifier(by),
        right: es.string(choice)
      },
      consequent: written(value),
      alternate: expression
    }
  }
  return expression
}

function attributeValue(name: string, value: ProjectValue): Value {
  if (typeof value === 'string') return value === '' && isFlag(name) ? null : value
  if ('prop' in value) return es.identifier(value.prop)
  return chosenValue(value, (chosen) => {
    if (chosen === null) return nothing
    return chosen === '' && isFlag(name) ? es.parseExpression('true') : es.string(chosen)
  })
}

export const attributesOf = (values: Record<string, ProjectValue>): astro.AstroAttribute[] =>
  Object.entries(values).map(([name, value]) => ({ name, value: attributeValue(name, value) }))

/** Tags whose content Astro would take for its own, unless told that it is the page's. */
const INLINE = new Set(['script', 'style', 'slot'])
const RAW = new Set(['script', 'style'])

/** A component with the props that a use gives it, `flags` being those that are on or off. */
function useOf(use: ProjectUse, flags: ReadonlySet<string>): astro.AstroElement {
  const attributes = Object.entries(use.props).map(([name, value]) =>
    flags.has(`${use.component}.${name}`) && typeof value === 'string'
      ? { name, value: null }
      : { name, value: attributeValue('', value) }
  )
  const { [CHILDREN]: children = [], ...named } = use.content
  const slots = Object.entries(named)
    .filter(([, nodes]) => nodes.length > 0)
    .map(([name, nodes]) =>
      astro.element(
        'Fragment',
        [{ name: 'slot', value: name }],
        nodes.map((node) => markupOf(node, flags))
      )
    )
  return astro.element(use.component, attributes, [
    ...slots,
    ...children.map((node) => markupOf(node, flags))
  ])
}

/** A node as Astro writes it. `flags` are the props, as `Component.prop`, that take no words. */
export function markupOf(node: ProjectNode, flags: ReadonlySet<string>): AstroNode {
  switch (node.type) {
    case 'text':
      return astro.text(node.text)
    case 'comment':
      return { type: 'comment', value: node.text }
    case 'words':
      return astro.expression(es.identifier(node.prop))
    case 'content':
      return astro.element(
        'slot',
        node.prop === CHILDREN ? [] : [{ name: 'name', value: node.prop }]
      )
    case 'use':
      return useOf(node, flags)
    default: {
      const { tag, attributes, children } = node
      const own = attributesOf(attributes)
      if (INLINE.has(tag)) own.push({ name: astro.INLINE, value: null })
      const content = children.map((child): AstroNode =>
        RAW.has(tag) && child.type === 'text'
          ? { type: 'raw', value: child.text }
          : markupOf(child, flags)
      )
      return { ...astro.element(tag, own, content), keepsSpaces: node.keepsSpaces }
    }
  }
}

/** Boxes on lines of their own; text and what is in a line with it as they are written. */
export function onLines(nodes: AstroNode[], isTight: boolean): AstroNode[] {
  if (isTight || nodes.length === 0) return nodes
  const isBreak = (node: AstroNode | undefined) =>
    node?.type === 'text' && isBlank({ type: 'text', text: node.value })
  const lines = [...nodes]
  if (!isBreak(lines[0])) lines.unshift(astro.text('\n'))
  if (!isBreak(lines.at(-1))) lines.push(astro.text('\n'))
  return lines
}
