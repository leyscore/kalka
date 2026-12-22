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
    return REFUSALS.find((refusal) => refusal === answer)
  }

  /** Frees the page now rather than when it is collected; it must not be used afterwards. */
  dispose(): void {
    released.unregister(this)
    this.engine.engine_source_drop(this.handle)
  }
}
