import { existsSync, readFileSync } from 'node:fs'

import { isComponent, type PathTest } from '#lint/paths.ts'
import { rule, type Inspection } from '#lint/rule.ts'
import type { Rule } from '@oxlint/plugins'
import {
  ElementTypes,
  NodeTypes,
  type AttributeNode,
  type DirectiveNode,
  type ElementNode,
  type ExpressionNode,
  type RootNode,
  type TemplateChildNode
} from '@vue/compiler-core'
import { parse, type SFCDescriptor } from 'vue/compiler-sfc'

type Prop = AttributeNode | DirectiveNode

let latest: { path: string; text: string; descriptor: SFCDescriptor } | undefined

/**
 * The whole component being linted. Oxlint gives plugins only its `<script>`, so the rest is read
 * from the file. Rules run file by file, so remembering one component saves parsing it per rule.
 */
export function componentOf({ code, path }: Inspection): SFCDescriptor {
  const text = existsSync(path) ? readFileSync(path, 'utf8') : code.text
  if (latest?.path !== path || latest.text !== text)
    latest = { path, text, descriptor: parse(text, { filename: path }).descriptor }
  return latest.descriptor
}

/** Every element of a template, in document order, those inside `v-if` and `v-for` included. */
export function* elementsIn(node: RootNode | TemplateChildNode): Generator<ElementNode> {
  if (node.type === NodeTypes.ELEMENT) yield node
  if (node.type !== NodeTypes.ELEMENT && node.type !== NodeTypes.ROOT) return
  for (const child of node.children) yield* elementsIn(child)
}

/** Every expression of a template: interpolations, directive values, and dynamic arguments. */
export function* expressionsIn(node: RootNode | TemplateChildNode): Generator<ExpressionNode> {
  if (node.type === NodeTypes.INTERPOLATION) yield node.content
  if (node.type !== NodeTypes.ELEMENT && node.type !== NodeTypes.ROOT) return
  if (node.type === NodeTypes.ELEMENT) {
    for (const prop of node.props) {
      if (prop.type !== NodeTypes.DIRECTIVE) continue
      if (prop.arg) yield prop.arg
      if (prop.exp) yield prop.exp
    }
  }
  for (const child of node.children) yield* expressionsIn(child)
}

/** An HTML element, as opposed to a component, a slot, or a `<template>`. */
export const isNativeElement = (element: ElementNode): boolean =>
  element.tagType === ElementTypes.ELEMENT

/** The text of `name="text"`. */
export function writtenValue(prop: Prop, name: string): string | undefined {
  return prop.type === NodeTypes.ATTRIBUTE && prop.name === name
    ? (prop.value?.content ?? '')
    : undefined
}

/** Whether `prop` is `:name="..."`. */
export function binds(prop: Prop, name: string): prop is DirectiveNode {
  if (prop.type !== NodeTypes.DIRECTIVE || prop.name !== 'bind') return false
  return prop.arg?.type === NodeTypes.SIMPLE_EXPRESSION && prop.arg.content === name
}

/** Whether `prop` sets `name`, to a text or to an expression. */
export const sets = (prop: Prop, name: string): boolean =>
  writtenValue(prop, name) !== undefined || binds(prop, name)

/** The Babel syntax tree of a template expression; simple names and paths have none. */
function syntaxOf(expression: ExpressionNode | undefined): object | undefined {
  return (expression?.type === NodeTypes.SIMPLE_EXPRESSION && expression.ast) || undefined
}

/** Whether a template expression is only a quoted text. */
export function isLiteralText(expression: ExpressionNode | undefined): boolean {
  const syntax = syntaxOf(expression)
  if (!syntax || !('type' in syntax)) return false
  if (syntax.type === 'TemplateLiteral')
    return (
      'expressions' in syntax && Array.isArray(syntax.expressions) && !syntax.expressions.length
    )
  return syntax.type === 'StringLiteral'
}

/** The plain functions a template expression calls, at any depth. */
export function callsIn(expression: ExpressionNode | undefined): string[] {
  const names: string[] = []
  const collect = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return
    if ('type' in value && value.type === 'CallExpression' && 'callee' in value) {
      const { callee } = value
      if (typeof callee === 'object' && callee !== null && 'name' in callee)
        names.push(String(callee.name))
    }
    for (const [key, child] of Object.entries(value)) if (key !== 'loc') collect(child)
  }
  collect(syntaxOf(expression))
  return names
}

interface TemplateRuleSpec {
  about: string
  message: string
  files?: PathTest
  /** What is wrong with the template: `true` for the rule's message, or a more specific one. */
  complaint(template: RootNode): boolean | string | undefined
}

/** A rule about a component's `<template>`, reported once per component. */
export function templateRule({
  about,
  complaint,
  files = isComponent,
  message
}: TemplateRuleSpec): Rule {
  return rule({
    about,
    message,
    files,
    visit: (file) => ({
      Program(program) {
        const template = componentOf(file).template?.ast
        const found = template && complaint(template)
        if (found) file.flag(program, found === true ? message : found)
      }
    })
  })
}
