import { engineExports, lend, takeResult, type EngineExports } from './runtime'

/** A property that letters of an element take, `own` when it is what the element itself has. */
export interface LetterStyle {
  name: string
  value: string
  own: boolean
}

/**
 * A change to written HTML. `id` is the element's, or the text's, as {@link HTMLSource.shown}
 * marks it; a null `value` takes the attribute or the property away.
 */
export type HTMLEdit =
  | { op: 'attribute' | 'style'; id: number; name: string; value: string | null }
  | { op: 'text'; id: number; value: string }
  /** Changes an element's words from `was`, as typing would, and keeps the markup among them. */
  | { op: 'retype'; id: number; was: string; value: string }
  /**
   * Styles the letters of an element from `start` to `end` in its words, `was`, counted in whole
   * characters.
   */
  | { op: 'dress'; id: number; was: string; start: number; end: number; styles: LetterStyle[] }
  /** Puts a text in a `<span>` of its own, which can be styled. */
  | { op: 'wrap'; id: number }
  /** Writes an element's content again. */
  | { op: 'content'; id: number; html: string }
  /**
   * Writes an element again, or the whole page for the document's id; what is still there keeps
   * its id.
   */
  | { op: 'replace'; id: number; html: string }
  /** Writes HTML in an element, before one of its children or, for null, after the last. */
  | { op: 'insert'; id: number; before: number | null; html: string }
  /**
   * Writes an element, as it is written now, in `parent`: moved there with the ids of all in it,
   * or once more with new ones.
   */
  | { op: 'move' | 'copy'; id: number; parent: number; before: number | null }
  | { op: 'remove'; id: number }
  /** Sets a property in a rule of the page's `<style>`; `id` is its place in {@link HTMLSource.rules}. */
  | { op: 'rule'; id: number; name: string; value: string | null }
  /** Writes a rule that sets one property, right after the one at the place `id`. */
  | { op: 'add-rule'; id: number; selector: string; name: string; value: string }
  /** Sets a property in a rule of {@link HTMLSource.states}, over what the element is at rest. */
  | { op: 'state'; id: number; rule: number; name: string; value: string | null }
  /** Gives an element a rule of its own for a state it has none for. */
  | ({ op: 'add-state'; id: number; name: string; value: string } & NewHTMLState)
  /** Takes away the rule at the place `id`, or only one selector of its list. */
  | { op: 'remove-rule'; id: number; part: number }
  /**
   * Has the property an element's `style` attribute was just given win over what the page's rules
   * insist on, and its states and its styles in windows of another width win over the property.
   */
  | ({ op: 'outrank'; id: number; name: string } & HTMLRoom)
  /**
   * Has the size an element was just given show: one in a line of text becomes a box, and the
   * side left alone stays as long as its layer though borders and padding now count in it.
   */
  | ({ op: 'resize'; id: number; layerWidth: number; layerHeight: number } & HTMLRoom)

/** How large what a page is seen in is. */
export interface HTMLRoom {
  /** The width of its window. */
  width: number
  /** The width inside elements around the one edited, by id, which an `@container` asks for. */
  boxes?: ReadonlyArray<readonly [id: number, width: number]>
}

/** When a new rule for an element applies: all that is given at once. */
export interface NewHTMLState {
  /** What follows `@media`, such as `(max-width: 600px)`. */
  media?: string
  /** A pseudo-class without its colon. */
  state?: string
  pseudo?: 'before' | 'after'
  /** The element whose state it is, when it is one around the element styled or before it. */
  of?: number
}

/** A rule of a page's `<style>`, as written. */
export interface HTMLRule {
  /** The selector, or the head of an at-rule such as `@media (width < 600px)`. */
  selector: string
  /** The heads of the rules it is in, outermost first. */
  around: string[]
  declarations: HTMLDeclaration[]
  /** For an `@media` about the width of the window, the widths it applies at, in pixels. */
  min?: number | null
  max?: number | null
  /**
   * Which of its selectors are not understood, so {@link HTMLSource.styles} leaves out what they
   * style; absent for a rule that styles no element, such as `@font-face`.
   */
  unread?: string[]
}

export interface HTMLDeclaration {
  name: string
  value: string
  important: boolean
}

/** A rule that says how an element looks other than at rest, or draws beside its content. */
export interface HTMLState {
  /** Its place in {@link HTMLSource.rules}. */
  rule: number
  /** Which selector of the rule's list styles the element, of how many `parts`. */
  part: number
  parts: number
  /** The `@media` and `@container` it is in, with the widths it applies at when it says them. */
  media: { text: string; min: number | null; max: number | null }[]
  /** Pseudo-classes it asks for, each of the element itself or of one around it. */
  states: { name: string; element: number }[]
  pseudo: 'before' | 'after' | null
  /** How many elements of the page it styles. */
  reach: number
  declarations: HTMLDeclaration[]
}

const NODE_KINDS = ['other', 'element', 'body', 'text'] as const

/** A node of a page: an element, the `<body>` among them, a text that shows, or `other`. */
export interface HTMLNode {
  id: number
  /** The element it is in; null for the document. */
  parent: number | null
  kind: (typeof NODE_KINDS)[number]
}

/** An element of a page as a browser reads it, or a text in it. */
export interface HTMLElementNode {
  id: number
  parent: number | null
  /** False for an element the browser added, such as a `<tbody>`, which no edit can name. */
  written: boolean
  /** The tag, for an element. */
  name?: string
  /** The attributes of an element, character references resolved. */
  attributes?: Readonly<Record<string, string>>
  /** The words, for a text. */
  text?: string
}

const REFUSALS = ['not-found', 'not-written', 'misread'] as const

/**
 * Why a page is left as it was: it has no such element, the browser added the element and no
 * text says it, or a browser would read the changed text as something else than was asked.
 */
export type HTMLEditRefusal = (typeof REFUSALS)[number]

/** The window a page is laid out for, in pixels. */
export interface PageWindow {
  height: number
  /** Given when the page is shown in a window of another width, whose `100vw` is not its own. */
  width?: number
  /** Given when the page is shown in a document whose root has another font size. */
  rem?: number
}

/** Frees a page's memory in the engine once the object that names it is collected. */
const released = new FinalizationRegistry<{ engine: EngineExports; handle: number }>(
  ({ engine, handle }) => engine.engine_source_drop(handle)
)

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { ignoreBOM: true })

/**
 * HTML and CSS as someone wrote them, in the engine's memory. The text is the document: an edit
 * replaces only the characters it is about, and an element keeps its id through the edits that
 * do not remove it.
 */
export class HTMLSource {
  /** How many edits it took, so that one that changed nothing is known without its text. */
  #edits = 0

  private constructor(
    private readonly engine: EngineExports,
    private readonly handle: number
  ) {
    released.register(this, { engine, handle }, this)
  }

  /**
   * Reads `html`, or undefined where the engine is off or cannot load. `ids` are those its
   * elements had, as {@link ids} gave them for the same text.
   */
  static create(html: string, ids?: readonly number[]): HTMLSource | undefined {
    const engine = engineExports()
    if (!engine) return undefined
    const answer = lend(engine, encoder.encode(html), (ptr, length) =>
      engine.engine_source_new(ptr, length)
    )
    const source = new HTMLSource(engine, new DataView(answer.buffer).getUint32(0, true))
    if (ids) source.restoreIds(ids)
    return source
  }

  /** How many edits it has taken: the same number means the same text. */
  get edits(): number {
    return this.#edits
  }

  /** The HTML as it is now. */
  get text(): string {
    const { engine, handle } = this
    return decoder.decode(takeResult(engine, engine.engine_source_text(handle)))
  }

  /**
   * The HTML to show in a frame as tall as its content. Each element has its id in the attribute
   * `mark`, and lengths such as `100vh` are those of `window`.
   */
  shown(mark: string, { height, width = 0, rem = 0 }: PageWindow): string {
    const { engine, handle } = this
    return decoder.decode(
      lend(engine, encoder.encode(mark), (ptr, length) =>
        engine.engine_source_shown(handle, ptr, length, height, width, rem)
      )
    )
  }

  /**
   * The HTML of an element as it is written, or the whole page for the document's id, each
   * element with its id in the attribute `mark`. The browser adds elements no text says, such as
   * a `<body>`: {@link outline} does not tell them apart, and asking for one throws.
   */
  marked(id: number, mark: string): string {
    const { engine, handle } = this
    return decoder.decode(
      lend(engine, encoder.encode(mark), (ptr, length) =>
        engine.engine_source_marked(handle, id, ptr, length)
      )
    )
  }

  /** The elements, texts and comments in document order, the document first. */
  outline(): HTMLNode[] {
    const { engine, handle } = this
    const answer = new DataView(takeResult(engine, engine.engine_source_outline(handle)).buffer)
    return Array.from({ length: answer.byteLength / 12 }, (_, at) => {
      const id = answer.getUint32(at * 12, true)
      const parent = answer.getUint32(at * 12 + 4, true)
      return {
        id,
        parent: parent === id ? null : parent,
        kind: NODE_KINDS[answer.getUint32(at * 12 + 8, true)] ?? 'other'
      }
    })
  }

  /** An element and all in it, in document order; nothing for an id the page does not have. */
  elements(id: number): HTMLElementNode[] {
    return this.told(id, false)
  }

  /** An element, or a text, without what is in it. */
  element(id: number): HTMLElementNode | undefined {
    return this.told(id, true)[0]
  }

  private told(id: number, alone: boolean): HTMLElementNode[] {
    const { engine, handle } = this
    const answer = takeResult(engine, engine.engine_source_elements(handle, id, Number(alone)))
    return JSON.parse(decoder.decode(answer))
  }

  /** The rules of its `<style>` elements in the order they are written, each after the one it is in. */
  rules(): HTMLRule[] {
    const { engine, handle } = this
    return JSON.parse(decoder.decode(takeResult(engine, engine.engine_source_rules(handle))))
  }

  /**
   * What the rules of the page and `style` attributes say of the properties `names` while nothing
   * is done to the page, seen this large: their values, for an element and each in it that has
   * some, by id and then by property.
   */
  atRest(id: number, names: readonly string[], room: HTMLRoom): Map<number, Map<string, string>> {
    const { engine, handle } = this
    const asked = encoder.encode(JSON.stringify({ id, names, ...room }))
    const answer = lend(engine, asked, (ptr, length) =>
      engine.engine_source_rest(handle, ptr, length)
    )
    const said: [number, [string, string][]][] = JSON.parse(decoder.decode(answer))
    return new Map(said.map(([element, values]) => [element, new Map(values)]))
  }

  /** The rules for an element's states, narrow windows and pseudo-elements; the last one wins. */
  states(id: number): HTMLState[] {
    return this.toldRules(id, false)
  }

  /** Every rule of the page for an element, those at rest among its states; the last one wins. */
  styles(id: number): HTMLState[] {
    return this.toldRules(id, true)
  }

  private toldRules(id: number, rest: boolean): HTMLState[] {
    const { engine, handle } = this
    const answer = takeResult(engine, engine.engine_source_states(handle, id, Number(rest)))
    return JSON.parse(decoder.decode(answer))
  }

  /**
   * The ids of its nodes, in document order, to read the same text again with; undefined while
   * they are the ones reading it gives, 0, 1, 2…
   */
  get ids(): readonly number[] | undefined {
    const ids = this.outline().map((node) => node.id)
    return ids.every((id, at) => id === at) ? undefined : ids
  }

  private restoreIds(ids: readonly number[]): void {
    const { engine, handle } = this
    const bytes = new DataView(new ArrayBuffer(ids.length * 4))
    for (const [at, id] of ids.entries()) bytes.setUint32(at * 4, id, true)
    lend(engine, new Uint8Array(bytes.buffer), (ptr, length) =>
      engine.engine_source_restore_ids(handle, ptr, length)
    )
  }

  /** Makes one change, or says why the page refused it. */
  edit(edit: HTMLEdit): HTMLEditRefusal | undefined {
    const { engine, handle } = this
    const answer = decoder.decode(
      lend(engine, encoder.encode(JSON.stringify(edit)), (ptr, length) =>
        engine.engine_source_edit(handle, ptr, length)
      )
    )
    const refused = REFUSALS.find((refusal) => refusal === answer)
    if (!refused) this.#edits++
    return refused
  }

  /** Frees the page now rather than when it is collected; it must not be used afterwards. */
  dispose(): void {
    released.unregister(this)
    this.engine.engine_source_drop(this.handle)
  }
}
