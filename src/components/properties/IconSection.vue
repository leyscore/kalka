<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, ref, watch } from 'vue'

import { iconLayerName } from '@kalka/scene-graph'
import { useCommonMessages, useIcon, usePanelMessages } from '@kalka/vue'

import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import IconPicker from '@/components/icon-picker/IconPicker.vue'
import IconPreview from '@/components/icon-picker/IconPreview.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import theme from '@/theme/select/app'

/** The icon a layer holds: another one in its place, its color, and the way out of being one. */
const panels = usePanelMessages()
const common = useCommonMessages()
const icon = useIcon()
const { color, frameId, modified, name, preview, setName } = icon
const field = tv(theme)()

/** An icon is named `set:icon`. */
const set = computed(() => name.value?.split(':', 1)[0] ?? '')
/** Empty, not an error, if the button is drawn once more just as the layer stops being an icon. */
const shownName = computed(() => (name.value ? iconLayerName(name.value) : ''))

/** The icon that waits for a yes, since taking it gives up the edits made to this one. */
const asked = ref<string>()
/** Asked about one icon, so choosing another layer takes the question away. */
watch(frameId, () => (asked.value = undefined))

function choose(next: string) {
  if (!modified.value) void icon.swap(next)
  else asked.value = next
}

function giveUpEdits() {
  if (asked.value !== undefined) void icon.swap(asked.value)
  asked.value = undefined
}
</script>

<template>
  <PanelSection v-if="name" :label="panels.icon">
    <template #actions>
      <template v-if="modified">
        <span data-property="icon-modified" class="mr-1 text-[11px] text-muted">
          {{ panels.iconModified }}
        </span>
        <IconButton :label="panels.resetIcon" @click="icon.reset">
          <icon-hugeicons-rotate-ccw class="size-3.5" />
        </IconButton>
      </template>
      <IconButton :label="panels.detachIcon" @click="icon.detach">
        <icon-hugeicons-unlink-01 class="size-3.5" />
      </IconButton>
    </template>

    <PanelFieldGroup :label="panels.swapIcon">
      <IconPicker :heading="panels.swapIcon" :selected="name" :set @select="choose">
        <template #trigger>
          <button
            type="button"
            data-property="icon-name"
            aria-haspopup="listbox"
            :aria-label="panels.swapIcon"
            :class="field.trigger()"
          >
            <IconPreview class="mr-1.5 size-3.5 text-surface" :svg="preview" />
            <span :class="field.value()">
              {{ shownName }}
              <span class="text-muted">{{ setName ?? set }}</span>
            </span>
            <icon-hugeicons-chevron-down class="ml-1 size-3 shrink-0 text-muted" />
          </button>
        </template>
      </IconPicker>
    </PanelFieldGroup>
    <PanelFieldGroup v-if="color" class="mt-1.5" :label="panels.iconColor">
      <ColorInput
        data-property="icon-color"
        editable
        :color
        @open-change="icon.setColorPicking"
        @update="icon.setColor"
      />
    </PanelFieldGroup>

    <AppConfirmationDialog
      tone="warning"
      :open="asked !== undefined"
      :heading="panels.swapEditedIconHeading"
      :description="panels.swapEditedIconDescription({ name: iconLayerName(asked ?? '') })"
      :confirm-label="panels.swapIcon"
      :cancel-label="common.cancel"
      @confirm="giveUpEdits"
      @update:open="(open) => open || (asked = undefined)"
    />
  </PanelSection>
</template>
