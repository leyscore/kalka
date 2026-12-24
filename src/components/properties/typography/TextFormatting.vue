<script setup lang="ts">
import { computed } from 'vue'
import IconBold from '~icons/hugeicons/bold'
import IconItalic from '~icons/hugeicons/italic'
import IconStrikethrough from '~icons/hugeicons/strikethrough'
import IconUnderline from '~icons/hugeicons/underline'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, type useTypography } from '@kalka/vue'

import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** The marks on a text, and its letter case. */
const { node, text } = defineProps<{ node: SceneNode; text: ReturnType<typeof useTypography> }>()
const { menu, panels } = useI18n()

const marks = computed(() => [
  {
    mark: 'bold',
    icon: IconBold,
    label: `${menu.value.bold} (${appMenuShortcutLabel('text.bold')})`,
    toggle: text.toggleBold
  },
  {
    mark: 'italic',
    icon: IconItalic,
    label: `${menu.value.italic} (${appMenuShortcutLabel('text.italic')})`,
    toggle: text.toggleItalic
  },
  {
    mark: 'underline',
    icon: IconUnderline,
    label: `${menu.value.underline} (${appMenuShortcutLabel('text.underline')})`,
    toggle: () => text.toggleDecoration('UNDERLINE')
  },
  {
    mark: 'strikethrough',
    icon: IconStrikethrough,
    label: menu.value.strikethrough,
    toggle: () => text.toggleDecoration('STRIKETHROUGH')
  }
])
const cases = computed(() => [
  { value: 'ORIGINAL' as const, label: panels.value.textCaseOriginal },
  { value: 'UPPER' as const, label: panels.value.textCaseUpper },
  { value: 'LOWER' as const, label: panels.value.textCaseLower },
  { value: 'TITLE' as const, label: panels.value.textCaseTitle }
])
</script>

<template>
  <PanelGrid class="mb-3" :columns="2">
    <PanelFieldGroup :label="panels.textFormatting">
      <div
        class="flex items-center justify-between rounded bg-panel-field p-0.5 hover:bg-panel-field-hover"
        role="toolbar"
        :aria-label="panels.textFormatting"
      >
        <IconButton
          v-for="{ icon, label, mark, toggle } in marks"
          :key="mark"
          size="xs"
          :label="label"
          :active="text.activeFormatting.value.includes(mark)"
          @click="toggle"
        >
          <component :is="icon" class="size-3.5" />
        </IconButton>
      </div>
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.textCase">
      <AppSelect
        :label="panels.textCase"
        :options="cases"
        :model-value="node.textCase"
        :preview="(textCase) => text.previewText(textCase && { textCase })"
        @update:model-value="text.setTextCase"
      />
    </PanelFieldGroup>
  </PanelGrid>
</template>
