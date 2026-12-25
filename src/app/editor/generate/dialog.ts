import { ref } from 'vue'

import type { Size } from '@kalka/scene-graph/primitives'

import type { GeneratedKind } from './kinds'
import type { Spot } from './spot'
import type { StyleChoice } from './styles'

/** A prompt Kalka wrote, and what it was written from. */
export interface WrittenPrompt {
  prompt: string
  spot: Spot['id'] | null
  style: StyleChoice
  /** The person's own words it develops, which they can have back; empty when there were none. */
  idea: string
}

/** An image to take after, small enough to send. */
export interface ExampleImage extends Size {
  id: string
  name: string
  /** A data URL. */
  url: string
}

/** The Generate dialog, opened from the toolbar, the Object menu or the palette. */
export const generateDialog = {
  open: ref(false),
  kind: ref<GeneratedKind>('svg'),
  /** What is asked, kept while the dialog is closed so that it can be tried again. */
  prompts: ref<Record<GeneratedKind, string>>({ svg: '', image: '' }),
  /** The last prompt Kalka wrote; another spot gets its own. */
  suggested: ref<WrittenPrompt | null>(null),
  /** The images a new one takes after, kept as the prompts are. */
  examples: ref<ExampleImage[]>([]),
  /** The new image takes the place of nothing, whatever is selected: it starts from that. */
  apart: ref(false)
}

export function openGenerate(kind: GeneratedKind): void {
  generateDialog.kind.value = kind
  generateDialog.apart.value = false
  generateDialog.open.value = true
}

/** Opens the dialog to make an image that takes after `example`. */
export function openGenerateFrom(example: ExampleImage): void {
  generateDialog.examples.value = [example]
  generateDialog.kind.value = 'image'
  generateDialog.apart.value = true
  generateDialog.open.value = true
}
