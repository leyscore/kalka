// A style sheet read as text, rule by rule, with each declaration as its author wrote it. The
// browser's own reading loses some: a shorthand that holds a variable comes back empty.

/** A rule: `.card`, or `@media print` with the rules in it. */
export interface CSSNode {
  /** What comes before the block, or the whole statement of one without a block. */
  prelude: string
  /** Declarations outside any rule nested in it; null for a statement such as `@layer a;`. */
  declarations: string | null
  children: CSSNode[]
}

/** The end of what starts at `at` and is not to be read into: a comment, a string, an address. */
function skipped(css: string, at: number): number {
  const character = css[at] ?? ''
  if (character === '\\') return at + 2
  if (character === '/' && css[at + 1] === '*') {
    const end = css.indexOf('*/', at + 2)
    return end === -1 ? css.length : end + 2
  }
  if (character === '"' || character === "'") {
    let end = at + 1
    while (end < css.length && css[end] !== character) end += css[end] === '\\' ? 2 : 1
    return end + 1
  }
  if (character === '(') {
    const isAddress =
      /url$/i.test(css.slice(Math.max(0, at - 3), at)) && !/^\(\s*["']/.test(css.slice(at, at + 20))
    let end = at + 1
    while (end < css.length && css[end] !== ')')
      end = isAddress ? end + (css[end] === '\\' ? 2 : 1) : Math.max(skipped(css, end), end + 1)
    return end + 1
  }
  return at
}

const COMMENTS = /("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')|\/\*[\s\S]*?(?:\*\/|$)/g

/** Text without its comments, on one line. */
function clean(css: string): string {
  return css
    .replace(COMMENTS, (_match, quoted?: string) => quoted ?? '')
    .replace(/\s*\n\s*/g, ' ')
    .trim()
}

class Reader {
  #at = 0

  constructor(private readonly css: string) {}

  /** The rules and the declarations up to the end of the block this is in. */
  block(): { declarations: string; children: CSSNode[] } {
    const children: CSSNode[] = []
    const declarations: string[] = []
    let start = this.#at
    const end = () => {
      const text = clean(this.css.slice(start, this.#at))
      this.#at++
      start = this.#at
      return text
    }
    while (this.#at < this.css.length) {
      const character = this.css[this.#at]
      if (character === '}') break
      if (character === '{') {
        // A variable may hold a block, which is no rule.
        const prelude = clean(this.css.slice(start, this.#at))
        if (/^--[\w-]+\s*:/.test(prelude)) {
          this.passBlock()
          continue
        }
        end()
        children.push({ prelude, ...this.block() })
        start = this.#at
      } else if (character === ';') {
        const text = end()
        if (text.startsWith('@')) children.push({ prelude: text, declarations: null, children: [] })
        else if (text) declarations.push(text)
      } else this.#at = Math.max(skipped(this.css, this.#at), this.#at + 1)
    }
    const last = end()
    if (last) declarations.push(last)
    return { declarations: declarations.join('; '), children }
  }

  private passBlock(): void {
    let depth = 0
    do {
      const character = this.css[this.#at]
      if (character === '{') depth++
      if (character === '}') depth--
      this.#at = Math.max(skipped(this.css, this.#at), this.#at + 1)
    } while (depth > 0 && this.#at < this.css.length)
  }

  sheet(): CSSNode[] {
    const nodes: CSSNode[] = []
    // A closing brace too many ends nothing.
    while (this.#at < this.css.length) nodes.push(...this.block().children)
    return nodes
  }
}

export function parseCSS(css: string): CSSNode[] {
  return new Reader(css.replace(/<!--|-->/g, '')).sheet()
}
