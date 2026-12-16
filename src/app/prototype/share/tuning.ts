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

export interface SharedTuningControl {
  id: string
  label: string
  min: number
  max: number
  step: number
  /** Where the slider starts, as the design has it. */
  value: number
  stops: SharedTuningStop[]
}

export interface SharedTuningPreset {
  id: string
  name: string
  /** Each slider's position, by the slider's id. */
  values: Record<string, number>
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
