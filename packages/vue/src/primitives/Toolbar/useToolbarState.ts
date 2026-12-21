import { clamp } from 'es-toolkit/math'
import { computed, ref } from 'vue'

import type { EditorToolDef, Tool } from '@kalka/core/editor'

/** The pages a phone's toolbar is split into, one shown at a time. */
const MOBILE_CATEGORIES = 3

const offers = ({ flyout }: EditorToolDef, tool: Tool) => flyout?.includes(tool) === true

/** Whether a toolbar button stands for the active tool, itself or one in its flyout. */
export function isToolbarToolActive(button: EditorToolDef, activeTool: Tool): boolean {
  return button.key === activeTool || offers(button, activeTool)
}

/** The tool a button shows: the active one if its flyout has it, else the last one chosen there. */
export function getToolbarToolSelection(
  button: EditorToolDef,
  activeTool: Tool,
  flyoutSelections?: ReadonlyMap<Tool, Tool>
): Tool {
  return offers(button, activeTool) ? activeTool : (flyoutSelections?.get(button.key) ?? button.key)
}

/**
 * What a toolbar shell keeps for itself, beside {@link useToolbar}: the page of tools a phone
 * shows and which way it last moved, for the slide between pages.
 */
export function useToolbarState() {
  const mobileCategory = ref(0)
  const slideDirection = ref(1)
  const last = MOBILE_CATEGORIES - 1

  function go(direction: 1 | -1) {
    const next = clamp(mobileCategory.value + direction, 0, last)
    if (next === mobileCategory.value) return
    slideDirection.value = direction
    mobileCategory.value = next
  }

  return {
    mobileCategory,
    slideDirection,
    hasPrev: computed(() => mobileCategory.value > 0),
    hasNext: computed(() => mobileCategory.value < last),
    isActive: isToolbarToolActive,
    activeKeyForTool: getToolbarToolSelection,
    goPrev: () => go(-1),
    goNext: () => go(1)
  }
}
