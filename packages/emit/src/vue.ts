import { escapeAttribute, escapeText } from 'entities'

import { printExpression, printModule, type SyntaxNode } from './estree'

// --- Template model ---

export type VueAttribute =
  | { type: 'static'; name: string; value: string }
  /** `:name="expression"` */
  | { type: 'bound'; name: string; expression: SyntaxNode }
  /** `v-model="expression"`, or `v-model:argument` for a model the component names */
  | { type: 'model'; argument?: string; expression: SyntaxNode }
  /** `v-if="expression"` */
  | { type: 'if'; expression: SyntaxNode }

/** Text a design holds. It is never read as template syntax, whatever it says. */
export interface VueText {
  type: 'text'
  value: string
}

/** `{{ expression }}`, from a syntax tree so that nothing but the expression is in it. */
export interface VueInterpolation {
  type: 'interpolation'
  expression: SyntaxNode
}

export interface VueElement {
  type: 'element'
  tag: string
  attributes: VueAttribute[]
  children: VueNode[]
}

export type VueNode = VueInterpolation | VueText | VueElement

export function attribute(name: string, value: string): VueAttribute {
  return { type: 'static', name, value }
}

export function bound(name: string, expression: SyntaxNode): VueAttribute {
  return { type: 'bound', name, expression }
}

export function model(expression: SyntaxNode, argument?: string): VueAttribute {
  return { type: 'model', expression, argument }
}

/** Renders the element it is on only while `expression` holds. */
export function renderIf(expression: SyntaxNode): VueAttribute {
  return { type: 'if', expression }
}

export function text(value: string): VueText {
  return { type: 'text', value }
}

export function interpolation(expression: SyntaxNode): VueInterpolation {
  return { type: 'interpolation', expression }
}

export function element(
  tag: string,
  attributes: VueAttribute[] = [],
  children: VueNode[] = []
): VueElement {
  return { type: 'element', tag, attributes, children }
}

// --- Printing templates ---

/** The attribute's name in the template, with the directive or shorthand its kind is written as. */
function attributeName(item: VueAttribute): string {
  switch (item.type) {
    case 'static':
      return item.name
    case 'bound':
      return `:${item.name}`
    case 'model':
      return item.argument ? `v-model:${item.argument}` : 'v-model'
    default:
      return 'v-if'
  }
}

function openingTag({ tag, attributes }: VueElement): string {
  let opening = `<${tag}`
  for (const item of attributes) {
    const value = item.type === 'static' ? item.value : printExpression(item.expression)
    opening += ` ${attributeName(item)}="${escapeAttribute(value)}"`
  }
  return opening
}

/** Vue looks for `{{` before it decodes entities, so a brace written as one stays a brace. */
function printText(value: string): string {
  return escapeText(value).replaceAll('{', '&#123;')
}

function printInterpolation(node: VueInterpolation): string {
  const code = printExpression(node.expression)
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
  if (node.type === 'interpolation') return indent + printInterpolation(node)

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
