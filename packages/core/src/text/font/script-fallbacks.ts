import { fontFallbackEntry, type FontFallbackScript } from '#core/text/fallbacks'

/** How the fonts of a script are found. Both add what they load to the fonts text draws with. */
export interface FallbackLoaders {
  installed: (family: string, allowVariable: boolean) => Promise<boolean>
  download: (family: string, characters: string, signal?: AbortSignal) => Promise<boolean>
}

type FallbackList = 'arabic' | 'cjk' | 'symbols'

const listFor = (script: FontFallbackScript): FallbackList =>
  script === 'arabic' || script === 'symbols' ? script : 'cjk'

/** The families text falls back to for characters its own font lacks, as they load. */
export class ScriptFallbacks {
  userAgent: string | undefined
  /** Lists text reads as they are, so a family added later serves text laid out before. */
  readonly families: Readonly<Record<FallbackList, string[]>> = { arabic: [], cjk: [], symbols: [] }
  readonly #whole = new Map<FontFallbackScript, Promise<string[]>>()

  constructor(private readonly loaders: FallbackLoaders) {}

  add(script: FontFallbackScript, family: string): void {
    const list = this.families[listFor(script)]
    if (!list.includes(family)) list.push(family)
  }

  /** Loads the families of a script: those installed, and those to download for `characters`. */
  async load(
    script: FontFallbackScript,
    characters: string,
    signal?: AbortSignal
  ): Promise<string[]> {
    // A request that can be cancelled is its caller's own; the others share one.
    if (signal) return this.#find(script, characters, script === 'cjk', signal)
    if (characters || (script !== 'arabic' && script !== 'cjk'))
      return this.#find(script, characters, false)
    const loaded = this.families[script]
    if (loaded.length > 0) return loaded
    const pending = this.#whole.get(script) ?? this.#find(script, '', script === 'cjk')
    this.#whole.set(script, pending)
    return pending
  }

  async #find(
    script: FontFallbackScript,
    characters: string,
    allowVariable: boolean,
    signal?: AbortSignal
  ): Promise<string[]> {
    const { localFamilies, remoteFamilies } = fontFallbackEntry(script, this.userAgent)
    for (const family of localFamilies) {
      signal?.throwIfAborted()
      if (await this.loaders.installed(family, allowVariable)) this.add(script, family)
    }

    const list = this.families[listFor(script)]
    if (list.length > 0 && !characters) return list
    const downloads = await Promise.allSettled(
      remoteFamilies.map((family) => this.loaders.download(family, characters, signal))
    )
    for (const [index, download] of downloads.entries())
      if (download.status === 'fulfilled' && download.value) this.add(script, remoteFamilies[index])
    return list
  }
}
