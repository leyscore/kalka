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
  /** Writes an element's content again. */
  | { op: 'content'; id: number; html: string }
  | { op: 'insert'; id: number; position: number; html: string }
  | { op: 'remove'; id: number }

const REFUSALS = ['not-found', 'not-written', 'misread'] as const

/**
 * Why a page is left as it was: it has no such element, the browser added the element and no
 * text says it, or a browser would read the changed text as something else than was asked.
 */
export type HTMLEditRefusal = (typeof REFUSALS)[number]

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
   * `mark`, and lengths such as `100vh` are those of a window `windowHeight` pixels tall.
   */
  shown(mark: string, windowHeight: number): string {
    const { engine, handle } = this
    return decoder.decode(
      lend(engine, encoder.encode(mark), (ptr, length) =>
        engine.engine_source_shown(handle, ptr, length, windowHeight)
      )
    )
  }

  /**
   * The ids of the elements and texts, in document order, to read the same text again with;
   * undefined while they are the ones reading it gives, 0, 1, 2…
   */
  get ids(): readonly number[] | undefined {
    const { engine, handle } = this
    const answer = new DataView(takeResult(engine, engine.engine_source_ids(handle)).buffer)
    const ids = Array.from({ length: answer.byteLength / 4 }, (_, at) =>
      answer.getUint32(at * 4, true)
    )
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
