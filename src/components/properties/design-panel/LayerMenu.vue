<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed } from 'vue'

import {
  usePanelMessages,
  useProjectMessages,
  useStateMessages,
  useVariableMessages
} from '@kalka/vue'

import type { OptionalSection } from '@/app/editor/design-panel/optional'
import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import { useCommandActions } from '@/components/properties/panel/actions'
import IconButton from '@/components/ui/button/IconButton.vue'

/** The menu beside a layer's name: masking, and the sections the layer does not use yet. */
const { sections } = defineProps<{ sections: readonly OptionalSection[] }>()
const emit = defineEmits<{ open: [section: OptionalSection] }>()

const panels = usePanelMessages()
const project = useProjectMessages()
const states = useStateMessages()
const variables = useVariableMessages()

const names = computed<Record<OptionalSection, string>>(() => ({
  presets: panels.value.framePreset,
  tweaks: variables.value.tweaks,
  slots: panels.value.slots,
  behaviour: panels.value.behaviour,
  usage: project.value.usage,
  shader: panels.value.shader,
  html: panels.value.html,
  states: states.value.title,
  guides: panels.value.layoutGrids
}))
const mask = useCommandActions({
  'selection-toggle-mask': 'selection.toggleMask'
})
const groups = computed(() => [
  {
    actions: sections.map((id) => ({
      id: `open-section-${id}`,
      label: names.value[id],
      run: () => emit('open', id)
    }))
  },
  { actions: mask.value }
])
</script>

<template>
  <ActionMenu width="min-w-48" :groups="groups">
    <DropdownMenuTrigger as-child>
      <IconButton :label="panels.moreSections" data-test-id="layer-more">
        <icon-hugeicons-more-horizontal class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
  </ActionMenu>
</template>
