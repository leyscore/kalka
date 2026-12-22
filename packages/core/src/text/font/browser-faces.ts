import type { InterVersion } from '@kalka/scene-graph'

import { IS_BROWSER } from '#core/constants'
import { cssFontFamily, fontFamilyServesInter } from '#core/text/inter'

/** A file of a font: the weights and slant it draws, and for a split family, its characters. */
export interface ProjectFaceData {
  /** A weight such as `400`, or a variable font's range, such as `100 900`. */
  weight: string
  style: 'normal' | 'italic'
  data: ArrayBuffer
  /** The characters the file covers, for a family split into one file per script. */
  unicodeRange?: string
}

/** A face the page can draw with, as handed to the browser. */
export interface BrowserFontFace extends ProjectFaceData {
  family: string
}

type FaceListener = (face: BrowserFontFace) => void

const FACE_KEYS = ['data', 'family', 'weight', 'style', 'unicodeRange'] as const

/** The faces given to the browser, for its own text and for documents with their own font sets. */
export class BrowserFaces {
  readonly #faces: BrowserFontFace[] = []
  readonly #listeners = new Set<FaceListener>()
  #loading: Promise<unknown> = Promise.resolve()

  /** The faces of a page of a document using `interVersion`, by the families it names. */
  on(interVersion: InterVersion): BrowserFontFace[] {
    return this.#faces.flatMap((face) => browserFaceFor(face, interVersion) ?? [])
  }

  listen(listener: FaceListener): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  add(face: BrowserFontFace): void {
    if (!IS_BROWSER) return
    // One file can be several faces: a variable font serves each weight it covers.
    if (!this.#faces.some((known) => FACE_KEYS.every((key) => known[key] === face[key]))) {
      this.#faces.push(face)
      for (const listener of this.#listeners) listener(face)
    }
    this.#loading = Promise.all([this.#loading, addToPage(face)])
  }

  /** Resolves once the page can draw with every face given so far. */
  async ready(): Promise<void> {
    await this.#loading
  }
}

async function addToPage({ family, data, ...descriptors }: BrowserFontFace): Promise<void> {
  const face = new FontFace(family, data, descriptors)
  try {
    document.fonts.add(await face.load())
  } catch {
    console.warn(`Failed to load font "${family}" (${descriptors.weight} ${descriptors.style})`)
  }
}

/**
 * A face handed to the browser as a page of a document using `interVersion` names it, or null
 * when it is the Inter that document does not use.
 */
export function browserFaceFor(
  face: BrowserFontFace,
  interVersion: InterVersion
): BrowserFontFace | null {
  if (!fontFamilyServesInter(face.family, interVersion)) return null
  const family = cssFontFamily(face.family)
  return family === face.family ? face : { ...face, family }
}
