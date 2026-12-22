<script setup lang="ts">
import { PopoverTrigger } from 'reka-ui'
import { nextTick, ref, useTemplateRef } from 'vue'

import type { SceneNode, SharedStyleType } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import AppInput from '@/components/ui/input/AppInput.vue'

import { styleKindForType } from './kinds'
import StyleEditPopover from './StyleEditPopover.vue'
import StyleLabel from './StyleLabel.vue'
import StyleRowMenu from './StyleRowMenu.vue'

/**
 * One style in Local styles: a click edits it, a double click renames it, and its menu, also on
 * a right-click as in Figma, renames, duplicates, moves or deletes it.
 */
const { type, name, label, definition, first, last } = defineProps<{
  type: SharedStyleType
  /** The full name, folder included. */
  name: string
  label: string
  definition: SceneNode | null
  first: boolean
  last: boolean
}>()
const emit = defineEmits<{
  rename: [name: string]
  duplicate: []
  move: [direction: 'up' | 'down']
  remove: []
}>()
const { panels } = useI18n()
const kind = styleKindForType(type)
const menuOpen = ref(false)
/** What is typed over the name, while it is being changed. */
const draft = ref<string | null>(null)
const nameInput = useTemplateRef('nameInput')

/** The `autofocus` attribute only works once per page load, so the field is focused by hand. */
async function startRename() {
  draft.value = name
  await nextTick()
  nameInput.value?.focus()
  nameInput.value?.select()
}

/** Enter, then leaving the field, both end here: the first one takes the name. */
function commitName() {
  const typed = draft.value?.trim()
  draft.value = null
  if (typed && typed !== name) emit('rename', typed)
}
</script>

<template>
  <StyleEditPopover :definition="definition">
    <div class="group/style flex h-8 min-w-0 items-center gap-1 rounded hover:bg-hover">
      <AppInput
        v-if="draft !== null"
        ref="nameInput"
        v-model="draft"
        size="sm"
        tone="panel"
        class="min-w-0 flex-1"
        :aria-label="panels.renameStyle"
        :data-test-id="`${kind}-style-rename-input`"
        @enter="commitName"
        @change="commitName"
        @keydown.escape.stop="draft = null"
      />
      <PopoverTrigger v-else as-child>
        <button
          type="button"
          class="flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-left"
          :aria-label="`${panels.editStyle}: ${name}`"
          v-bind="{ [`data-local-${kind}-style`]: name }"
          @dblclick="startRename"
          @contextmenu.prevent="menuOpen = true"
        >
          <StyleLabel :type="type" :label="label" :definition="definition" />
        </button>
      </PopoverTrigger>
      <StyleRowMenu
        v-model:open="menuOpen"
        :kind="kind"
        :first="first"
        :last="last"
        @rename="startRename"
        @duplicate="emit('duplicate')"
        @move="emit('move', $event)"
        @remove="emit('remove')"
      />
    </div>
  </StyleEditPopover>
</template>
