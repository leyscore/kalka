import { escapeAttribute, escapeText } from 'entities'

import { printExpression, printModule, type SyntaxNode } from './estree'

// --- Template model ---

/** Something written between a tag's name and its end: text as it is, or an expression to run. */
export type VueAttribute = { name: string; value: string } | { name: string; run: SyntaxNode }

export type VueNode =
  /** Text a design holds. It is never read as template syntax, whatever it says. */
  | { type: 'text'; value: string }
  /** `{{ expression }}`, from a syntax tree so that nothing but the expression is in it. */
  | { type: 'interpolation'; expression: SyntaxNode }
  | VueElement

export interface VueElement {
  type: 'element'
  children: VueNode[]
  attributes: VueAttribute[]
  tag: string
}

// --- Making nodes ---

export const attribute = (name: string, value: string): VueAttribute => ({ name, value })

/** `:name="expression"` */
export const bound = (name: string, run: SyntaxNode): VueAttribute => ({ name: `:${name}`, run })

/** `v-model="expression"`, or `v-model:argument` for a model the component names. */
export const model = (run: SyntaxNode, argument?: string): VueAttribute => ({
  name: argument ? `v-model:${argument}` : 'v-model',
  run
})

/** Renders the element it is on only while `condition` holds. */
export const renderIf = (condition: SyntaxNode): VueAttribute => ({ name: 'v-if', run: condition })

export const text = (value: string): VueNode => ({ type: 'text', value })

export const interpolation = (expression: SyntaxNode): VueNode => ({
  type: 'interpolation',
  expression
})

export const element = (
  tag: string,
  attributes: VueAttribute[] = [],
  children: VueNode[] = []
): VueElement => ({ type: 'element', tag, attributes, children })

// --- Printing templates ---

function openingTag({ tag, attributes }: VueElement): string {
  const written = attributes.map((item) => {
    const value = 'run' in item ? printExpression(item.run) : item.value
    return ` ${item.name}="${escapeAttribute(value)}"`
  })
  return `<${tag}${written.join('')}`
}

/** Vue looks for `{{` before it decodes entities, so a brace written as one stays a brace. */
function printText(value: string): string {
  return escapeText(value).replaceAll('{', '&#123;')
}

function printInterpolation(expression: SyntaxNode): string {
  const code = printExpression(expression)
  // The template compiler stops at the first `}}`, even one inside a string.
  if (code.includes('}}')) {
    throw new Error(`An interpolated expression cannot contain "}}": ${code}`)
  }
  return `{{ ${code} }}`
}

/**
 * Markup from `depth` levels in. An element that holds only elements puts each on its own line.
 * Vue turns whitespace beside text into a space, so one that holds text or an interpolation is
 * written on a single line, all it contains included, which `depth` null stands for.
 */
function printNode(node: VueNode, depth: number | null): string {
  const indent = depth === null ? '' : '  '.repeat(depth)
  if (node.type === 'text') return indent + printText(node.value)
  if (node.type === 'interpolation') return indent + printInterpolation(node.expression)

  const opening = indent + openingTag(node)
  if (node.children.length === 0) return `${opening} />`

  const holdsText = node.children.some(({ type }) => type !== 'element')
  const inner = depth === null || holdsText ? null : depth + 1
  const content = node.children.map((item) => printNode(item, inner))
  const closing = `</${node.tag}>`
  if (inner === null) return `${opening}>${content.join('')}${closing}`
  return [`${opening}>`, ...content, indent + closing].join('\n')
}

export function printTemplate(root: VueNode): string {
  return printNode(root, 0)
}

// --- Single-file components ---

export interface VueComponent {
  /** What `<script setup lang="ts">` holds, as an `es` program. */
  script: SyntaxNode
  template: VueNode
  /** CSS for a `<style scoped>` block, left out when there is none. */
  style?: string
}

const RAW_CLOSING_TAG = /<\/(?=script|style)/gi

/**
 * A block whose content is not markup and so runs to the first closing tag with its name. An
 * imported design can put one in a string or a CSS value; `<\/` means the same to JavaScript and
 * CSS there and does not end the block.
 */
function rawBlock(name: string, attributes: string, content: string): string {
  const safe = content.trim().replace(RAW_CLOSING_TAG, String.raw`<\/`)
  return `<${name} ${attributes}>\n${safe}\n</${name}>`
}

export function printComponent(component: VueComponent): string {
  const blocks = [
    rawBlock('script', 'setup lang="ts"', printModule(component.script)),
    `<template>\n${printNode(component.template, 1)}\n</template>`
  ]
  if (component.style) blocks.push(rawBlock('style', 'scoped', component.style))
  return blocks.map((block) => `${block}\n`).join('\n')
}
