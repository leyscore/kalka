import type { SyntaxNode } from '@lezer/common'
import { decodeHTML } from 'entities'
import { compact } from 'es-toolkit/array'

import { DESIGN_JSX_ELEMENTS } from '../schema'
import { FRAGMENT, type TreeNode } from '../tree'
import { readLiteral } from './literals'

/** An element in a preview. */
export interface JSXPreviewNode extends TreeNode {
  children: (JSXPreviewNode | string)[]
  /** Where it starts in the source, which stays the same as more source arrives. */
  sourceStart: number
}

/** A stretch of source the preview leaves out for now. */
export interface JSXPreviewPending extends Pick<SyntaxNode, 'from' | 'to'> {
  /** `incomplete` when the rest may still come, `unsupported` when it takes running code. */
  reason: 'incomplete' | 'unsupported'
}

export interface JSXPreviewSnapshot {
  tree: JSXPreviewNode | null
  pending: JSXPreviewPending[]
}

const LIMITS = { depth: 100, elements: 10_000 }

const knownTypes = new Map(DESIGN_JSX_ELEMENTS.map(({ name, runtimeType }) => [name, runtimeType]))

/** The type of a tag name; undefined for a component, whose code would have to run. */
function typeOfTag(name: string): string | undefined {
  const isIntrinsic = /^[a-z][\w-]*$/.test(name)
  return knownTypes.get(name) ?? (isIntrinsic ? name : undefined)
}

function* childrenOf(node: SyntaxNode): Generator<SyntaxNode> {
  for (let child = node.firstChild; child; child = child.nextSibling) yield child
}

function isBroken(node: SyntaxNode): boolean {
  if (node.type.isError) return true
  for (const child of childrenOf(node)) if (isBroken(child)) return true
  return false
}

/** JSX text as React reads it: line breaks and the indentation around them are one space. */
function foldLines(text: string): string {
  const lines = text.replaceAll('\t', ' ').split(/\r\n|\n|\r/)
  if (lines.length === 1) return lines[0]
  const last = lines.length - 1
  const trimmed = lines.map((line, index) => {
    const indented = index === 0 ? line : line.replace(/^ +/, '')
    return index === last ? indented : indented.replace(/ +$/, '')
  })
  return compact(trimmed).join(' ')
}

/** Cuts an entity or a surrogate pair that has only half arrived, so it never shows as text. */
function withoutHalfCharacter(text: string): string {
  return text.replace(/&(?:#x?[\da-f]*|[a-z]*)$/i, '').replace(/[\uD800-\uDBFF]$/, '')
}

/** Reads the elements of a parsed source whose values are plain data. Runs none of it. */
class PreviewReader {
  readonly pending: JSXPreviewPending[] = []
  private elements = 0

  constructor(private readonly source: string) {}

  read(root: SyntaxNode): JSXPreviewNode | null {
    const drawing = root.firstChild
    if (!drawing) return null
    if (drawing.name === 'JSXElement') return this.element(drawing, 0)
    this.leaveOut(drawing, isBroken(root) ? 'incomplete' : 'unsupported')
    return null
  }

  private text({ from, to }: SyntaxNode): string {
    return this.source.slice(from, to)
  }

  private leaveOut({ from, to }: SyntaxNode, reason: JSXPreviewPending['reason']): void {
    this.pending.push({ from, to, reason })
  }

  private element(node: SyntaxNode, depth: number): JSXPreviewNode | null {
    this.elements += 1
    if (depth > LIMITS.depth || this.elements > LIMITS.elements)
      throw new RangeError('JSX preview tree limit exceeded')
    const tag = node.firstChild
    if (!tag || !/^JSX(?:OpenTag|SelfClosingTag|FragmentTag)$/.test(tag.name)) {
      this.leaveOut(node, 'unsupported')
      return null
    }
    // The parser closes a tag that is still being written; the source shows whether it is.
    const end = tag.lastChild
    if (!end || !/^\/?>$/.test(this.text(end)) || isBroken(tag)) {
      this.leaveOut(tag, 'incomplete')
      return null
    }
    const type = this.typeOf(tag)
    if (type === undefined) {
      this.leaveOut(tag, 'unsupported')
      return null
    }
    const props = this.props(tag)
    if (!props) return null
    return { type, props, children: this.children(node, depth), sourceStart: node.from }
  }

  private typeOf(tag: SyntaxNode): string | undefined {
    if (this.text(tag) === '<>') return FRAGMENT
    const name = tag.getChild('JSXIdentifier') ?? tag.getChild('JSXBuiltin')
    return name ? typeOfTag(this.text(name)) : undefined
  }

  /** The props that are known; null when a spread could change any of them. */
  private props(tag: SyntaxNode): Record<string, unknown> | null {
    const entries: Array<[name: string, value: unknown]> = []
    for (const attribute of childrenOf(tag)) {
      if (attribute.name === 'JSXSpreadAttribute') {
        this.leaveOut(attribute, 'unsupported')
        return null
      }
      if (attribute.name !== 'JSXAttribute') continue
      const name = attribute.firstChild
      const value = name?.name === 'JSXIdentifier' ? this.attributeValue(attribute, name) : null
      if (name && value) entries.push([this.text(name), value.value])
      else if (!value && name?.name !== 'JSXIdentifier') this.leaveOut(attribute, 'unsupported')
    }
    return Object.fromEntries(entries)
  }

  private attributeValue(attribute: SyntaxNode, name: SyntaxNode): { value: unknown } | null {
    const written = attribute.lastChild
    if (!written || written.from === name.from) return { value: true }
    if (written.name === 'JSXEscape') return this.expression(written)
    if (written.name === 'JSXAttributeValue') {
      const quoted = this.text(written).slice(1, -1)
      return { value: decodeHTML(quoted.replace(/\r\n|[\r\n\t]/g, ' ')) }
    }
    this.leaveOut(attribute, 'unsupported')
    return null
  }

  /** What `{…}` holds, when it is all there and only data. */
  private expression(braces: SyntaxNode): { value: unknown } | null {
    const written = this.text(braces)
    if (!written.endsWith('}') || isBroken(braces)) {
      this.leaveOut(braces, 'incomplete')
      return null
    }
    const literal = readLiteral(written.slice(1, -1))
    if (!literal) this.leaveOut(braces, 'unsupported')
    return literal
  }

  private children(node: SyntaxNode, depth: number): JSXPreviewNode['children'] {
    const [, ...inside] = childrenOf(node)
    return inside.flatMap((child): JSXPreviewNode['children'] => {
      if (child.name === 'JSXElement') {
        const element = this.element(child, depth + 1)
        if (element?.type === FRAGMENT) return element.children
        return element ? [element] : []
      }
      if (child.name === 'JSXText') return compact([this.textChild(child)])
      if (child.name === 'JSXEscape') return this.expressionChild(child)
      if (isBroken(child)) this.leaveOut(child, 'incomplete')
      return []
    })
  }

  private textChild(node: SyntaxNode): string {
    const isLast = node.to === this.source.length
    const written = this.text(node)
    return decodeHTML(foldLines(isLast ? withoutHalfCharacter(written) : written))
  }

  private expressionChild(node: SyntaxNode): string[] {
    const value = this.expression(node)?.value
    if (typeof value === 'string' || typeof value === 'number') return [String(value)]
    if (typeof value === 'object' && value !== null) this.leaveOut(node, 'unsupported')
    return []
  }
}

/** The part of a parsed source that can be drawn already, and what it leaves out. */
export function readPreview(root: SyntaxNode, source: string): JSXPreviewSnapshot {
  const reader = new PreviewReader(source)
  const tree = reader.read(root)
  return { tree, pending: reader.pending }
}
