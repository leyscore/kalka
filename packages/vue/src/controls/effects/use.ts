import { ref } from 'vue'

import { copyEffects, type Effect, type SceneNode } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import {
  createDefaultEffect,
  effectChoices,
  effectKindDefaults,
  isBlur,
  isShadow
} from '#vue/controls/effects/kinds'
import { useEditor } from '#vue/editor/context'
import { useEffectMessages, useI18n } from '#vue/i18n/useI18n.js'

type PatchEffect = (index: number, changes: Partial<Effect>) => void

/**
 * Returns effect-editing helpers for property panels.
 *
 * This composable manages default effect creation, expanded-row state,
 * scrub-preview behavior, and effect type/color updates.
 */
export function useEffectsControls() {
  const editor = useEditor()
  const { panels } = useI18n()
  const messages = useEffectMessages()

  /** The one effect whose settings show. */
  const expandedIndex = ref<number | null>(null)
  /** What the layer had before a drag. A dragged effect lets go of its style, so it is kept too. */
  let before: Pick<SceneNode, 'effects' | 'effectStyleId'> | undefined

  function show(node: SceneNode, index: number, changes: Partial<Effect>) {
    const effects = node.effects.map((effect, at) =>
      at === index ? { ...effect, ...changes } : effect
    )
    editor.updateNode(node.id, { effects })
    editor.requestRender()
  }

  function scrubEffect(node: SceneNode | null, index: number, changes: Partial<Effect>) {
    if (!node) return
    before ??= { effects: copyEffects(node.effects), effectStyleId: node.effectStyleId }
    show(node, index, changes)
  }

  function commitEffect(node: SceneNode | null, index: number, changes: Partial<Effect>) {
    if (!node) return
    const previous = before
    before = undefined
    show(node, index, changes)
    if (previous) editor.commitNodeUpdate(node.id, previous, 'Change effect')
  }

  function adjustExpandedAfterRemove(index: number) {
    const expanded = expandedIndex.value
    if (expanded === null || expanded < index) return
    expandedIndex.value = expanded === index ? null : expanded - 1
  }

  return {
    expandedIndex,
    /** Read on render, so the names follow the language. */
    get effectOptions() {
      return effectChoices(panels.value, messages.value)
    },
    createDefaultEffect,
    isShadow,
    isBlur,
    scrubEffect,
    commitEffect,
    updateType(patch: PatchEffect, node: SceneNode | null, index: number, type: Effect['type']) {
      if (node) patch(index, effectKindDefaults(type, node.effects[index]))
    },
    updateColor: (patch: PatchEffect, index: number, color: Color) => patch(index, { color }),
    adjustExpandedAfterRemove,
    handleRemove(remove: (index: number) => void, index: number) {
      remove(index)
      adjustExpandedAfterRemove(index)
    },
    toggleExpand(index: number) {
      expandedIndex.value = expandedIndex.value === index ? null : index
    }
  }
}
