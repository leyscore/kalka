import type { SceneGraph } from '@kalka/scene-graph'

/**
 * The live settings a designer shares with a client link: the sliders of an artboard's
 * Settings, and the presets marked to share. The client's page has no Kalka to work out what a
 * slider does, so each slider comes with the CSS its every step gives, worked out here; the page
 * applies the nearest step's custom properties on the screen's root.
 */
export interface SharedTuningStop {
  value: number
  /** CSS custom properties, `--name: value`, as the HTML export writes the document's variables. */
  css: Record<string, string>
}

export interface SharedTuningRange {
  type?: 'range'
  id: string
  label: string
  min: number
  max: number
  step: number
  /** Where the slider starts, as the design has it. */
  value: number
  /** `hue` draws the track as the colour wheel, for a slider that turns a colour. */
  track?: 'plain' | 'hue'
  stops: SharedTuningStop[]
}

export interface SharedTuningOption {
  id: string
  label: string
  css: Record<string, string>
  /** The colour a swatch shows: hex, rgb() or hsl(). */
  color?: string
}

/** Colour swatches, a switch (two options: off, then on) or a list of choices. */
export interface SharedTuningChoice {
  type: 'swatches' | 'toggle' | 'choice'
  id: string
  label: string
  /** The option the design has, by id. */
  value: string
  options: SharedTuningOption[]
}

export type SharedTuningControl = SharedTuningRange | SharedTuningChoice

export interface SharedTuningPreset {
  id: string
  name: string
  /** Each slider's position, or each other control's option, by the control's id. */
  values: Record<string, number | string>
}

export interface SharedTuning {
  controls: SharedTuningControl[]
  presets: SharedTuningPreset[]
}

/** The most steps a slider sends: enough to feel continuous, few enough to stay small. */
export const MAX_TUNING_STOPS = 60

/**
 * The settings the document shares with clients, or null when it shares none. Live settings
 * keep their sliders and presets in the plugin data of each artboard's Settings collection;
 * until a document has any, nothing is shared and the client's page shows no Settings button.
 */
export function sharedTuning(_graph: SceneGraph): SharedTuning | null {
  // Live settings fill this in: each Settings collection's sliders and shared presets.
  return null
}
