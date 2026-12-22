<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed, toRef } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import { usePanelMessages } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/session'
import type { LibraryService } from '@/app/libraries'
import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import type { MenuAction } from '@/components/properties/panel/actions'
import Tip from '@/components/ui/overlay/Tip.vue'

import { useInstanceUpdate } from './use'

/** Shows on an instance whose library moved on: updates it, or opens the review of changes. */
const { editor, node, service } = defineProps<{
  editor: EditorStore
  node: SceneNode | null | undefined
  service: LibraryService
}>()
const emit = defineEmits<{ review: [] }>()
const panels = usePanelMessages()
const { available, updateSelectedInstance, updating } = useInstanceUpdate(
  toRef(() => node),
  editor,
  service
)

const actions = computed((): MenuAction[] => [
  {
    id: 'instance-update-selected',
    label: panels.value.updateSelectedInstance,
    disabled: updating.value,
    run: () => void updateSelectedInstance()
  },
  {
    id: 'instance-review-update',
    label: panels.value.reviewLibraryUpdate,
    run: () => emit('review')
  }
])
</script>

<template>
  <ActionMenu v-if="available" :groups="[{ actions }]" width="min-w-48">
    <Tip :label="panels.updateSelectedInstance">
      <DropdownMenuTrigger as-child>
        <button
          type="button"
          :aria-label="panels.updateSelectedInstance"
          data-test-id="instance-update-action"
          :disabled="updating"
          class="flex size-7 items-center justify-center rounded bg-accent/10 text-primary hover:bg-accent/20 data-[state=open]:bg-accent/20 disabled:opacity-50"
        >
          <icon-hugeicons-refresh-cw
            :class="['size-3.5', updating && 'animate-spin motion-reduce:animate-none']"
          />
        </button>
      </DropdownMenuTrigger>
    </Tip>
  </ActionMenu>
</template>
