import type { Paragraph, TypefaceFontProvider } from 'canvaskit-wasm'

import type { SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { ResourceCache } from '#core/cache/resource'
import type { MissingGlyphOccurrence } from '#core/text/resolver'

import { PARAGRAPH_INPUT_KEYS, shapingInputs, type ParagraphInput } from './paragraph-inputs'

const MAX_PARAGRAPHS = 1024
/** The text all kept paragraphs hold together, in UTF-16 units: a bound on work, not on bytes. */
const MAX_TEXT_UNITS = 256 * 1024
/** Layout measures a text at a few widths; past this many they are not coming back. */
const MAX_SIZES = 16

/** The fonts a text is shaped with: a renderer's, as they were at a font generation. */
export interface FontSnapshot {
  provider: TypefaceFontProvider
  generation: number
}

export interface PreparedText {
  paragraph: Paragraph
  missingGlyphs?: MissingGlyphOccurrence[]
}

interface KeptText extends PreparedText {
  nodeId: string
  /** What the paragraph was built from, which has to be the same for it to be used again. */
  inputs: ParagraphInput[]
  units: number
}

/** What shaping a layer's text showed. It holds no native memory, so it outlives paragraphs. */
interface ShapingFacts {
  inputs: ParagraphInput[]
  /** Every character has a glyph. */
  covered: boolean
  sizes: Map<number, Size>
}

function sameInputs(before: ParagraphInput[], now: ParagraphInput[]): boolean {
  return before.length === now.length && before.every((input, index) => input === now[index])
}

/**
 * Laid out text kept between draws, with what shaping it showed. Everything is dropped once the
 * loaded fonts change: `generation` counts those changes, and a new provider starts them over.
 */
export class TextPreparationCache {
  private readonly paragraphs: ResourceCache<string, KeptText>
  /** The paragraphs of each layer: one per color it is drawn in, and one to look for glyphs. */
  private readonly keysByNode = new Map<string, Set<string>>()
  private facts = new WeakMap<SceneNode, ShapingFacts>()
  /** Layers whose facts are void. Edits name a layer by ID, and facts are kept by the layer. */
  private readonly voided = new Set<string>()
  private fonts: FontSnapshot | null = null

  constructor(
    private readonly maxParagraphs = MAX_PARAGRAPHS,
    private readonly maxTextUnits = MAX_TEXT_UNITS
  ) {
    this.paragraphs = new ResourceCache({
      maxEntries: maxParagraphs,
      maxWeight: maxTextUnits,
      weight: ({ units }) => units,
      dispose: ({ nodeId, paragraph }, key) => {
        const keys = this.keysByNode.get(nodeId)
        keys?.delete(key)
        if (keys?.size === 0) this.keysByNode.delete(nodeId)
        paragraph.delete()
      }
    })
  }

  /** Lends `consume` a paragraph it must not keep, delete or lay out at another width. */
  use<T>(
    node: SceneNode,
    variant: string,
    fonts: FontSnapshot,
    build: () => Paragraph,
    consume: (prepared: PreparedText) => T
  ): T {
    this.enter(fonts)
    const key = `${node.id}\0${variant}`
    const inputs = PARAGRAPH_INPUT_KEYS.map((name) => node[name])
    const kept = this.paragraphs.get(key)
    if (kept && sameInputs(kept.inputs, inputs)) return consume(kept)
    // Facts are checked against their own inputs, so a resize that spares them keeps them.
    if (kept) this.deleteNode(node.id, { keepShaping: true })

    const made: KeptText = { nodeId: node.id, inputs, units: node.text.length, paragraph: build() }
    if (this.keep(key, made)) return consume(made)
    try {
      return consume(made)
    } finally {
      made.paragraph.delete()
    }
  }

  /** Whether shaping `node`'s text with these fonts showed a glyph for each character. */
  hasGlyphCoverage(node: SceneNode, fonts: FontSnapshot): boolean {
    return this.isCurrent(fonts) && this.knownFacts(node)?.covered === true
  }

  /** Call only once every glyph was seen to exist in the fonts this cache was last used with. */
  recordGlyphCoverage(node: SceneNode): void {
    this.factsOf(node).covered = true
  }

  /** The size of `node`'s text wrapped at `layoutWidth`, computed once per shaping and width. */
  measure(node: SceneNode, layoutWidth: number, fonts: FontSnapshot, compute: () => Size): Size {
    this.enter(fonts)
    const { sizes } = this.factsOf(node)
    const known = sizes.get(layoutWidth)
    if (known) return known
    const size = compute()
    if (sizes.size >= MAX_SIZES) sizes.clear()
    sizes.set(layoutWidth, size)
    return size
  }

  /**
   * Drops a layer's paragraphs, and what shaping them showed unless `keepShaping`: keep it for
   * changes `shapingInputs` would notice by itself, such as layout resizing the box.
   */
  deleteNode(id: string, { keepShaping = false } = {}): void {
    if (!keepShaping) this.voided.add(id)
    // Nobody asked about these layers again, so forget every fact rather than grow the list.
    if (this.voided.size > this.maxParagraphs) this.forgetFacts()
    for (const key of this.keysByNode.get(id) ?? []) this.paragraphs.delete(key)
  }

  clear(): void {
    this.forgetFacts()
    this.paragraphs.clear()
  }

  private isCurrent({ generation, provider }: FontSnapshot): boolean {
    return this.fonts?.generation === generation && this.fonts.provider === provider
  }

  private enter(fonts: FontSnapshot): void {
    if (this.isCurrent(fonts)) return
    this.clear()
    this.fonts = fonts
  }

  private keep(key: string, text: KeptText): boolean {
    if (text.units > this.maxTextUnits || !this.paragraphs.set(key, text)) return false
    const keys = this.keysByNode.get(text.nodeId) ?? new Set()
    this.keysByNode.set(text.nodeId, keys.add(key))
    return true
  }

  private forgetFacts(): void {
    this.facts = new WeakMap()
    this.voided.clear()
  }

  private knownFacts(node: SceneNode): ShapingFacts | undefined {
    if (this.voided.delete(node.id)) this.facts.delete(node)
    const facts = this.facts.get(node)
    return facts && sameInputs(facts.inputs, shapingInputs(node)) ? facts : undefined
  }

  private factsOf(node: SceneNode): ShapingFacts {
    const known = this.knownFacts(node)
    if (known) return known
    const facts: ShapingFacts = { inputs: shapingInputs(node), covered: false, sizes: new Map() }
    this.facts.set(node, facts)
    return facts
  }
}
