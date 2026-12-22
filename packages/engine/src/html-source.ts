import { engineExports, lend, takeResult, type EngineExports } from './runtime'

/**
 * A change to written HTML. `id` is the element's, or the text's, as {@link HTMLSource.shown}
 * marks it; a null `value` takes the attribute or the property away.
 */
export type HTMLEdit =
  | { op: 'attribute' | 'style'; id: number; name: string; value: string | null }
  | { op: 'text'; id: number; value: string }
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

  /** Reads `html`, or undefined where the engine is off or cannot load. */
  static create(html: string): HTMLSource | undefined {
    const engine = engineExports()
    if (!engine) return undefined
    const answer = lend(engine, encoder.encode(html), (ptr, length) =>
      engine.engine_source_new(ptr, length)
    )
    return new HTMLSource(engine, new DataView(answer.buffer).getUint32(0, true))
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
