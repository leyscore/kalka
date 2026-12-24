import {
  COLOR_TWEAK_KINDS,
  STRING_TWEAK_KINDS,
  TWEAK_KINDS,
  TWEAK_RANGES,
  clampTweakValue,
  composedTweakValue,
  findArtboardTweaks,
  withTweaks,
  type TweakControl,
  type TweakKind,
  type TweakPreset,
  type TweakTarget,
  type TweakValue,
  type Tweaks,
  type VariableCollection
} from '@kalka/scene-graph'
import { randomHex } from '@kalka/scene-graph/random'

import type { createNodeActions } from '#core/editor/nodes'
import type { EditorContext } from '#core/editor/types'
import type { createVariableActions } from '#core/editor/variables'

import { TWEAK_SCOPES, planTweaks } from './plan'

export { tweakCSSValues } from './css'
export { HEADING_FONT_SIZE, planTweaks, type PlannedTweak } from './plan'

type VariableActions = ReturnType<typeof createVariableActions>
type NodeActions = ReturnType<typeof createNodeActions>

/** The words tweak variables are named with, in the person's language. */
export interface TweakNames {
  /** The collection's name for an artboard, such as `Home tweaks`. */
  collection: (artboardName: string) => string
  kinds: Readonly<Record<TweakKind, string>>
}

export const DEFAULT_TWEAK_NAMES: TweakNames = {
  collection: (artboard) => `${artboard} tweaks`,
  kinds: {
    spacing: 'Spacing',
    radius: 'Radius',
    headings: 'Headings',
    text: 'Text',
    contrast: 'Contrast',
    shadow: 'Shadow',
    accent: 'Accent',
    color: 'Color',
    dark: 'Surface',
    font: 'Font'
  }
}

/** What creating tweaks did: the collection, and the kinds it found something for. */
export interface TweakCreation {
  collectionId: string
  kinds: TweakKind[]
}

function orderControls(controls: TweakControl[]): TweakControl[] {
  return [...controls].sort((a, b) => TWEAK_KINDS.indexOf(a.kind) - TWEAK_KINDS.indexOf(b.kind))
}

export function createTweakActions(
  ctx: EditorContext,
  variables: VariableActions,
  nodes: NodeActions
) {
  /** Replaces a collection's tweaks as one undo entry. */
  function writeTweaks(collectionId: string, next: Tweaks | undefined, coalesceKey?: string) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return
    const previous = structuredClone(collection.pluginData ?? [])
    const following = withTweaks(collection, next)
    const apply = (entries: VariableCollection['pluginData']) => {
      const target = ctx.graph.variableCollections.get(collectionId)
      if (target) target.pluginData = structuredClone(entries)
      ctx.requestRefresh()
    }
    apply(following)
    ctx.undo.push({
      label: 'Update tweaks',
      forward: () => apply(following),
      inverse: () => apply(previous),
      coalesceKey
    })
  }

  function getTweaks(artboardId: string): Tweaks | undefined {
    return findArtboardTweaks(ctx.graph, artboardId)?.tweaks
  }

  /**
   * Writes tweaks into their variables: each variable shows its base turned by every tweak that
   * drives it, so dark mode and contrast, or a swatch and the accent, add up. The caller records
   * the tweaks.
   */
  function applyTweaks(
    collection: VariableCollection,
    tweaks: Tweaks,
    controls: readonly TweakControl[],
    coalesceKey?: string
  ) {
    const ids = new Set(controls.flatMap((control) => control.targets.map((t) => t.variableId)))
    const updates = []
    for (const id of ids) {
      const value = composedTweakValue(tweaks.controls, id)
      if (value !== undefined) updates.push({ id, modeId: collection.defaultModeId, value })
    }
    if (updates.length > 0) variables.updateVariableValues(updates, coalesceKey)
  }

  /** Tweaks driving another's variables: dark mode the contrast's, the swatches the accent's. */
  function shareTargets(tweaks: Tweaks) {
    const find = (kind: TweakKind) => tweaks.controls.find((control) => control.kind === kind)
    const join = (into: TweakControl, from: TweakControl) => {
      for (const target of from.targets) {
        if (!into.targets.some((known) => known.variableId === target.variableId))
          into.targets.push(structuredClone(target))
      }
    }
    const contrast = find('contrast')
    const dark = find('dark')
    if (contrast && dark) join(dark, contrast)
    const accent = find('accent')
    if (!accent) return
    let color = find('color')
    if (!color) {
      color = { kind: 'color', value: TWEAK_RANGES.color.neutral, targets: [] }
      tweaks.controls.push(color)
    }
    join(color, accent)
    // The design's main accent is its most vivid color, which the plan puts first.
    const main = accent.targets[0]?.base
    if (!color.anchor && main && typeof main === 'object') color.anchor = structuredClone(main)
  }

  /**
   * Finds what the artboard draws that a slider can drive, binds it to variables of the
   * artboard's tweak collection, and records the sliders. Run again, it takes in layers added
   * since, at the sliders' current positions. Returns undefined when nothing can be tweaked.
   */
  function createTweaks(
    artboardId: string,
    names: TweakNames = DEFAULT_TWEAK_NAMES
  ): TweakCreation | undefined {
    const artboard = ctx.graph.getNode(artboardId)
    if (!artboard) return undefined
    const plan = planTweaks(ctx.graph, artboardId)
    const existing = findArtboardTweaks(ctx.graph, artboardId)
    if (plan.length === 0) {
      return existing
        ? {
            collectionId: existing.collection.id,
            kinds: existing.tweaks.controls.map((c) => c.kind)
          }
        : undefined
    }
    return ctx.undo.runBatch('Create tweaks', () => {
      let collection = existing?.collection
      if (!collection) {
        collection = ctx.graph.createCollection(names.collection(artboard.name))
        variables.addCollection(collection)
      }
      const tweaks: Tweaks = existing
        ? structuredClone(existing.tweaks)
        : { artboardId, controls: [], presets: [] }
      for (const planned of plan) {
        let control = tweaks.controls.find((candidate) => candidate.kind === planned.kind)
        if (!control) {
          control = { kind: planned.kind, value: TWEAK_RANGES[planned.kind].neutral, targets: [] }
          tweaks.controls.push(control)
        }
        for (const value of planned.values) {
          const name = `${names.kinds[planned.kind]}/${value.key}`
          const variableId = ensureVariable(collection, control, name, value.value, value.role)
          for (const binding of value.bindings) {
            nodes.bindVariable(binding.nodeId, binding.field, variableId)
          }
        }
      }
      shareTargets(tweaks)
      tweaks.controls = orderControls(tweaks.controls)
      // New variables start at their base; this brings them to the tweaks' current positions.
      applyTweaks(collection, tweaks, tweaks.controls)
      writeTweaks(collection.id, tweaks)
      ctx.requestRender()
      return { collectionId: collection.id, kinds: tweaks.controls.map((c) => c.kind) }
    })
  }

  /** The control's variable for a value, made at the control's current position if new. */
  function ensureVariable(
    collection: VariableCollection,
    control: TweakControl,
    name: string,
    base: TweakValue,
    role?: TweakTarget['role']
  ): string {
    const known = control.targets.find(
      (target) => ctx.graph.variables.get(target.variableId)?.name === name
    )
    if (known) return known.variableId
    let type: 'COLOR' | 'STRING' | 'FLOAT' = 'FLOAT'
    if (COLOR_TWEAK_KINDS.has(control.kind)) type = 'COLOR'
    else if (STRING_TWEAK_KINDS.has(control.kind)) type = 'STRING'
    const variable = ctx.graph.createVariable(name, type, collection.id, structuredClone(base))
    if (type === 'FLOAT') variable.unit = 'px'
    variable.scopes = [...TWEAK_SCOPES[control.kind]]
    variable.hiddenFromPublishing = true
    variables.addVariable(variable)
    control.targets.push({
      variableId: variable.id,
      base: structuredClone(base),
      ...(role ? { role } : {})
    })
    return variable.id
  }

  /**
   * Moves one slider. A drag passes one `coalesceKey` for all its steps so it undoes as one.
   */
  function setTweakValue(artboardId: string, kind: TweakKind, value: number, coalesceKey?: string) {
    const found = findArtboardTweaks(ctx.graph, artboardId)
    const control = found?.tweaks.controls.find((candidate) => candidate.kind === kind)
    if (!found || !control) return
    const next = clampTweakValue(kind, value)
    if (next === control.value) return
    ctx.undo.runBatch(
      'Tweak',
      () => {
        const tweaks = structuredClone(found.tweaks)
        const changed = tweaks.controls.find((candidate) => candidate.kind === kind)
        if (!changed) return
        changed.value = next
        applyTweaks(found.collection, tweaks, [changed], coalesceKey)
        writeTweaks(found.collection.id, tweaks, coalesceKey)
      },
      coalesceKey
    )
  }

  /** Moves several sliders at once, as a preset does; kinds left out go back to neutral. */
  function setTweakValues(
    artboardId: string,
    values: Partial<Record<TweakKind, number>>,
    label = 'Apply tweak preset'
  ) {
    const found = findArtboardTweaks(ctx.graph, artboardId)
    if (!found) return
    ctx.undo.runBatch(label, () => {
      const tweaks = structuredClone(found.tweaks)
      const moved: TweakControl[] = []
      for (const control of tweaks.controls) {
        const value = control.hidden
          ? TWEAK_RANGES[control.kind].neutral
          : clampTweakValue(
              control.kind,
              values[control.kind] ?? TWEAK_RANGES[control.kind].neutral
            )
        if (value === control.value) continue
        control.value = value
        moved.push(control)
      }
      applyTweaks(found.collection, tweaks, moved)
      writeTweaks(found.collection.id, tweaks)
    })
  }

  /** Every slider back to where the design started. */
  function resetTweaks(artboardId: string) {
    setTweakValues(artboardId, {}, 'Reset tweaks')
  }

  function updatePresets(
    artboardId: string,
    change: (presets: TweakPreset[], tweaks: Tweaks) => TweakPreset[]
  ) {
    const found = findArtboardTweaks(ctx.graph, artboardId)
    if (!found) return
    const tweaks = structuredClone(found.tweaks)
    tweaks.presets = change(tweaks.presets, tweaks)
    ctx.undo.runBatch('Update tweak presets', () => writeTweaks(found.collection.id, tweaks))
  }

  /** Saves the sliders' current positions under a name; returns the preset's id. */
  function saveTweakPreset(artboardId: string, name: string): string | undefined {
    if (!getTweaks(artboardId)) return undefined
    const id = randomHex(8)
    updatePresets(artboardId, (presets, tweaks) => [
      ...presets,
      {
        id,
        name: name.trim().slice(0, 120),
        values: Object.fromEntries(
          tweaks.controls
            .filter((control) => !control.hidden)
            .map((control) => [control.kind, control.value])
        )
      }
    ])
    return id
  }

  function applyTweakPreset(artboardId: string, presetId: string) {
    const preset = getTweaks(artboardId)?.presets.find((candidate) => candidate.id === presetId)
    if (preset) setTweakValues(artboardId, preset.values)
  }

  function renameTweakPreset(artboardId: string, presetId: string, name: string) {
    const trimmed = name.trim().slice(0, 120)
    if (!trimmed) return
    updatePresets(artboardId, (presets) =>
      presets.map((preset) => (preset.id === presetId ? { ...preset, name: trimmed } : preset))
    )
  }

  function deleteTweakPreset(artboardId: string, presetId: string) {
    updatePresets(artboardId, (presets) => presets.filter((preset) => preset.id !== presetId))
  }

  /** Offers a preset to the client on the shared prototype link, or stops offering it. */
  function setTweakPresetShared(artboardId: string, presetId: string, shared: boolean) {
    updatePresets(artboardId, (presets) =>
      presets.map((preset) =>
        preset.id === presetId ? { ...preset, shared: shared || undefined } : preset
      )
    )
  }

  /** Shows or hides a slider; a hidden slider puts its values back first. */
  function setTweakHidden(artboardId: string, kind: TweakKind, hidden: boolean) {
    const found = findArtboardTweaks(ctx.graph, artboardId)
    if (!found) return
    ctx.undo.runBatch(hidden ? 'Hide tweak' : 'Show tweak', () => {
      const tweaks = structuredClone(found.tweaks)
      const control = tweaks.controls.find((candidate) => candidate.kind === kind)
      if (!control) return
      const neutral = TWEAK_RANGES[kind].neutral
      if (hidden && control.value !== neutral) {
        control.value = neutral
        applyTweaks(found.collection, tweaks, [control])
      }
      control.hidden = hidden || undefined
      writeTweaks(found.collection.id, tweaks)
    })
  }

  /**
   * Removes the artboard's tweaks: layers keep the values they show now, as plain values, and
   * the tweak variables go. One undo step brings everything back.
   */
  function removeTweaks(artboardId: string) {
    const found = findArtboardTweaks(ctx.graph, artboardId)
    if (!found) return
    const ids = new Set(found.collection.variableIds)
    ctx.undo.runBatch('Remove tweaks', () => {
      for (const node of ctx.graph.nodesSetting('boundVariables')) {
        for (const [field, variableId] of Object.entries(node.boundVariables)) {
          if (ids.has(variableId)) nodes.unbindVariable(node.id, field)
        }
      }
      variables.removeCollection(found.collection.id)
    })
  }

  return {
    getTweaks,
    createTweaks,
    setTweakValue,
    setTweakValues,
    resetTweaks,
    saveTweakPreset,
    applyTweakPreset,
    renameTweakPreset,
    deleteTweakPreset,
    setTweakPresetShared,
    setTweakHidden,
    removeTweaks
  }
}
