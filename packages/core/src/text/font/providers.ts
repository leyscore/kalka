import type { CanvasKit, TypefaceFontProvider } from 'canvaskit-wasm'

interface AttachedProvider {
  provider: TypefaceFontProvider
  canvasKit: CanvasKit
  /** The files it was given, by family: a file given twice would be a second typeface. */
  given: Map<string, Set<ArrayBuffer>>
}

/** Fonts are read from their first four bytes on; less than that is no font. */
const SIGNATURE_BYTES = 4

/** The CanvasKit font providers in use, each given every file that loads. */
export class FontProviders {
  #attached: AttachedProvider[] = []
  #generation = 0

  /** Goes up whenever text laid out before may come out differently now. */
  get generation(): number {
    return this.#generation
  }

  /** The provider attached last. */
  get current(): TypefaceFontProvider | null {
    return this.#attached.at(-1)?.provider ?? null
  }

  /** The last provider `canvasKit` made: another build's provider cannot shape with it. */
  madeBy(canvasKit: CanvasKit): TypefaceFontProvider | null {
    return this.#attached.findLast((entry) => entry.canvasKit === canvasKit)?.provider ?? null
  }

  attach(
    canvasKit: CanvasKit,
    provider: TypefaceFontProvider,
    files: Iterable<[family: string, data: ArrayBuffer]>
  ): void {
    this.detach(provider)
    const entry: AttachedProvider = { provider, canvasKit, given: new Map() }
    this.#attached.push(entry)
    this.#generation++
    for (const [family, data] of files) this.#give(entry, family, data)
  }

  /** Forgets one provider, or all of them. */
  detach(provider?: TypefaceFontProvider | null): void {
    this.#attached = provider ? this.#attached.filter((entry) => entry.provider !== provider) : []
  }

  register(family: string, data: ArrayBuffer): void {
    for (const entry of this.#attached) this.#give(entry, family, data)
  }

  #give({ provider, given }: AttachedProvider, family: string, data: ArrayBuffer): void {
    const files = given.get(family) ?? new Set()
    if (data.byteLength < SIGNATURE_BYTES || files.has(data)) return
    try {
      provider.registerFont(data, family)
    } catch {
      // A file CanvasKit cannot read may still draw in the browser.
      return
    }
    given.set(family, files.add(data))
    this.#generation++
  }
}
