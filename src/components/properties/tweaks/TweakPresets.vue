<script setup lang="ts">
import {
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuItemIndicator,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuTrigger
} from 'reka-ui'
import { nextTick, ref } from 'vue'

import type { TweakPreset } from '@kalka/scene-graph'

import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import Tip from '@/components/ui/overlay/Tip.vue'
import { tweakPresets } from '@/theme/tweaks'

import { useTweakLabels } from './useTweakLabels'

/**
 * Saved presets as chips: a click applies one, a right click renames, shares or deletes it, and
 * Save names the sliders' current positions in place.
 */
const { presets, activeId } = defineProps<{
  presets: readonly TweakPreset[]
  /** The preset the sliders match now, if any. */
  activeId: string | undefined
}>()
const emit = defineEmits<{
  apply: [id: string]
  save: [name: string]
  rename: [id: string, name: string]
  share: [id: string, shared: boolean]
  remove: [id: string]
}>()

const { messages } = useTweakLabels()
const ui = tweakPresets()
const menuCls = useMenuUI({ content: 'min-w-44' })
const itemCls = menuItem({ justify: 'start', class: 'relative pl-7' })

/** The preset being named: `new` while saving, a preset's id while renaming. */
const editing = ref<string | null>(null)
const draft = ref('')

function focusInput(element: unknown) {
  if (element instanceof HTMLInputElement)
    void nextTick(() => {
      element.focus()
      element.select()
    })
}

function startSave() {
  draft.value = messages.value.tweaksPresetDefault({ count: String(presets.length + 1) })
  editing.value = 'new'
}

function startRename(preset: TweakPreset) {
  draft.value = preset.name
  editing.value = preset.id
}

function commit() {
  const name = draft.value.trim()
  const target = editing.value
  editing.value = null
  if (!name || !target) return
  if (target === 'new') emit('save', name)
  else emit('rename', target, name)
}
</script>

<template>
  <div :class="ui.root()" data-test-id="tweak-presets">
    <span :class="ui.label()">{{ messages.tweaksPresets }}</span>
    <template v-for="preset in presets" :key="preset.id">
      <input
        v-if="editing === preset.id"
        :ref="focusInput"
        v-model="draft"
        :class="ui.input()"
        :aria-label="messages.tweaksPresetName"
        @keydown.enter.prevent="commit"
        @keydown.escape.prevent="editing = null"
        @blur="commit"
      />
      <Tip v-else :label="preset.shared ? messages.tweaksShared : messages.tweaksPresetHint">
        <ContextMenuRoot :modal="false">
          <ContextMenuTrigger as-child>
            <button
              type="button"
              :class="ui.chip()"
              :data-active="preset.id === activeId"
              @click="emit('apply', preset.id)"
            >
              <icon-hugeicons-share-08 v-if="preset.shared" class="size-3 shrink-0" />
              <span class="truncate">{{ preset.name }}</span>
            </button>
          </ContextMenuTrigger>
          <ContextMenuPortal>
            <ContextMenuContent :class="menuCls.content">
              <ContextMenuItem :class="itemCls" @select="startRename(preset)">
                {{ messages.tweaksRenamePreset }}
              </ContextMenuItem>
              <ContextMenuCheckboxItem
                :model-value="!!preset.shared"
                :class="itemCls"
                @update:model-value="emit('share', preset.id, $event === true)"
              >
                <ContextMenuItemIndicator class="absolute left-2">
                  <icon-hugeicons-check class="size-3.5" />
                </ContextMenuItemIndicator>
                {{ messages.tweaksShareWithClient }}
              </ContextMenuCheckboxItem>
              <ContextMenuSeparator :class="menuCls.separator" />
              <ContextMenuItem :class="itemCls" @select="emit('remove', preset.id)">
                {{ messages.tweaksDeletePreset }}
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenuPortal>
        </ContextMenuRoot>
      </Tip>
    </template>
    <input
      v-if="editing === 'new'"
      :ref="focusInput"
      v-model="draft"
      :class="ui.input()"
      :aria-label="messages.tweaksPresetName"
      data-test-id="tweak-preset-name"
      @keydown.enter.prevent="commit"
      @keydown.escape.prevent="editing = null"
      @blur="commit"
    />
    <Tip v-else :label="messages.tweaksSavePresetHint">
      <button type="button" :class="ui.add()" data-test-id="tweak-preset-save" @click="startSave">
        <icon-hugeicons-add-01 class="size-3" />
        {{ messages.tweaksSavePreset }}
      </button>
    </Tip>
  </div>
</template>
