import type { Plugin } from 'vite'

/** What the plugin reads of a syntax tree's node. */
interface SyntaxNode {
  type: string
  start: number
  end: number
}

/** Characters V8 cannot keep a source with at one byte each. */
const WIDE = /[\u0100-\uffff]/g
/** One of them after a backslash, which an escape in its place would change the meaning of. */
const ESCAPED_WIDE = /\\[\u0100-\uffff]/

const isNode = (value: unknown): value is SyntaxNode =>
  typeof value === 'object' && value !== null && 'type' in value && 'start' in value

/** The parts of a tree where `\u2026` reads as the character. */
const ESCAPABLE = new Set(['Literal', 'TemplateElement', 'Identifier'])

function* escapable(node: SyntaxNode): Generator<SyntaxNode> {
  if (ESCAPABLE.has(node.type)) return yield node
  for (const [name, child] of Object.entries(node)) {
    // A tag reads its template as written, `String.raw` for one: what it holds stays.
    if (node.type === 'TaggedTemplateExpression' && name === 'quasi') {
      for (const part of Object.values(child).flat())
        if (isNode(part) && part.type !== 'TemplateElement') yield* escapable(part)
      continue
    }
    for (const part of Array.isArray(child) ? child : [child])
      if (isNode(part)) yield* escapable(part)
  }
}

const escape = (character: string) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`

/** The same program with the wide characters of its strings, regexes, templates and names escaped. */
export function escapeWide(code: string, program: SyntaxNode): string {
  let written = ''
  let from = 0
  // A template lists its texts, then its expressions, which lie between them.
  const parts = [...escapable(program)].toSorted((a, b) => a.start - b.start)
  for (const { start, end } of parts) {
    const text = code.slice(start, end)
    // A shorthand property names its key and its value in one place.
    if (start < from || ESCAPED_WIDE.test(text)) continue
    written += code.slice(from, start) + text.replace(WIDE, escape)
    from = end
  }
  return written + code.slice(from)
}

/**
 * Writes the scripts of the build without a character past Latin-1. V8 keeps a script's source
 * while the page lives, at one byte a character, but at two for the whole of it once a single
 * arrow or a word of Russian needs them: ten megabytes for the first screen's two chunks alone.
 */
export function latinChunksPlugin(): Plugin {
  return {
    name: 'kalka-latin-chunks',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const wide = (code: string) => code.search(WIDE) >= 0
        for (const file of Object.values(bundle)) {
          if (file.type === 'chunk') {
            if (wide(file.code)) file.code = escapeWide(file.code, this.parse(file.code))
          } else if (/\/assets\/|^assets\//.test(file.fileName) && file.fileName.endsWith('.js')) {
            // Workers are built on their own and come as assets.
            const code = file.source.toString()
            if (wide(code)) file.source = escapeWide(code, this.parse(code))
          }
        }
      }
    }
  }
}
