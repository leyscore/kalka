<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import CopyIcon from '~icons/hugeicons/copy'
import DeleteIcon from '~icons/hugeicons/delete-02'
import PinIcon from '~icons/hugeicons/pin'

import type { VariableCollection, VariableCollectionMode } from '@kalka/scene-graph'
import { selectTarget, useI18n } from '@kalka/vue'

import {
  changeConditionKind,
  modeConditionCSS,
  parseModeCondition,
  type ConditionKind,
  type ModeCondition
} from '@/app/editor/tokens/conditions'
import { manualModeSelector } from '@/app/editor/tokens/list'
import AppBadge from '@/components/ui/feedback/AppBadge.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import DraftInput from '@/components/variables/inspector/DraftInput.vue'
import { useFieldClasses } from '@/components/variables/inspector/useFieldClasses'
import TokenActionsMenu, {
  type TokenAction
} from '@/components/variables/menu/TokenActionsMenu.vue'
import { useConditionText } from '@/components/variables/useConditionText'
import { useTokensPanel } from '@/components/variables/useTokensPanel'

/** One mode of a collection: its name, what turns it on, and the CSS that comes to. */
const { collection, mode } = defineProps<{
  collection: VariableCollection
  mode: VariableCollectionMode
}>()

const { variables: messages } = useI18n()
const { kindOptions, hint } = useConditionText()
const { editor, renameMode, duplicateMode, setDefaultMode, removeMode } = useTokensPanel()
const classes = useFieldClasses()

const isDefault = computed(() => mode.modeId === collection.defaultModeId)
const actions = computed<TokenAction[]>(() => {
  const { modeId } = mode
  const pin = {
    id: 'set-default-mode',
    label: messages.value.setDefaultMode,
    icon: PinIcon,
    run: () => setDefaultMode(modeId)
  }
  return [
    {
      id: 'duplicate-mode',
      label: messages.value.duplicateMode,
      icon: CopyIcon,
      run: () => duplicateMode(modeId)
    },
    ...(isDefault.value ? [] : [pin]),
    {
      id: 'delete-mode',
      label: messages.value.deleteMode,
      icon: DeleteIcon,
      apart: true,
      danger: true,
      disabled: collection.modes.length === 1,
      run: () => removeMode(modeId)
    }
  ]
})

const stored = computed(() => mode.condition ?? '')
/** The CSS of a preset reads back as that preset, so wanting to write it by hand is held here. */
const byHand = ref(false)
watch(stored, () => {
  byHand.value = false
})
const condition = computed<ModeCondition>(() =>
  byHand.value ? { kind: 'custom', css: stored.value } : parseModeCondition(stored.value)
)
const selector = computed(() => manualModeSelector(collection, mode.modeId) ?? '')

function store(next: ModeCondition) {
  const css = modeConditionCSS(next) ?? ''
  if (css !== stored.value) editor.setModeCondition(collection.id, mode.modeId, css)
}

function pick(kind: ConditionKind) {
  const next = changeConditionKind(condition.value, kind)
  byHand.value = kind === 'custom'
  // Custom CSS starts from what the mode is written under now.
  store(next.kind === 'custom' ? { ...next, css: next.css || selector.value } : next)
}

function setWidth(text: string) {
  const width = Number(text)
  if (!('width' in condition.value && Number.isFinite(width) && width > 0)) return false
  store({ ...condition.value, width })
}
</script>

<template>
  <div :class="classes.mode" data-test-id="variables-mode">
    <div :class="classes.fieldRow">
      <DraftInput
        required
        class="min-w-0 flex-1"
        :aria-label="messages.renameMode"
        :stored="mode.name"
        :apply="(name) => renameMode(mode.modeId, name)"
        @dblclick="selectTarget($event)"
      />
      <AppBadge v-if="isDefault">{{ messages.defaultMode }}</AppBadge>
      <TokenActionsMenu :label="messages.modeActions({ mode: mode.name })" :actions="actions" />
    </div>

    <template v-if="isDefault">
      <span :class="classes.label">{{ messages.alwaysOn }}</span>
      <code :class="classes.modeCSS">:root</code>
    </template>
    <template v-else>
      <span :class="classes.label">{{ messages.appliesWhen }}</span>
      <AppSelect
        :model-value="condition.kind"
        :options="kindOptions()"
        :label="`${mode.name}: ${messages.appliesWhen}`"
        :ui="{ trigger: 'w-full' }"
        data-test-id="variables-mode-condition"
        @update:model-value="pick"
      />
      <DraftInput
        v-if="'width' in condition"
        type="number"
        unit="px"
        :aria-label="`${mode.name}: ${messages.conditionWidth}`"
        :stored="String(condition.width)"
        :apply="setWidth"
        data-test-id="variables-mode-width"
      />
      <DraftInput
        v-if="condition.kind === 'custom'"
        code
        :aria-label="`${mode.name}: ${messages.condition}`"
        :placeholder="selector"
        :stored="stored"
        :apply="(css) => store({ kind: 'custom', css })"
      />
      <code v-else :class="classes.modeCSS" data-test-id="variables-mode-css">{{
        modeConditionCSS(condition) ?? selector
      }}</code>
      <span :class="classes.hint">{{ hint(collection, mode.modeId, condition) }}</span>
    </template>
  </div>
</template>
