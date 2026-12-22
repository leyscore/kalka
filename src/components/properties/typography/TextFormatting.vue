<script setup lang="ts">
import { computed } from 'vue'
import IconBold from '~icons/hugeicons/bold'
import IconItalic from '~icons/hugeicons/italic'
import IconStrikethrough from '~icons/hugeicons/strikethrough'
import IconUnderline from '~icons/hugeicons/underline'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, type useTypography } from '@kalka/vue'

import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import NumberField from '@/components/inputs/NumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** The marks on a text, its letter case, and where it stops when it does not fit. */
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
const truncations = computed(() => [
  { value: 'DISABLED' as const, label: panels.value.truncationDisabled },
  { value: 'ENDING' as const, label: panels.value.truncationEnding }
])
</script>

<template>
  <div class="border-t border-border pt-3">
    <PanelFieldGroup
      class="mb-3"
      :label="panels.textFormatting"
      :ui="{ container: 'flex-row gap-1.5' }"
    >
      <div
        class="inline-flex items-center gap-0.5 rounded bg-panel-field p-0.5 hover:bg-panel-field-hover"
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

    <PanelGrid class="mb-3" :columns="2">
      <PanelFieldGroup :label="panels.textCase">
        <AppSelect
          :label="panels.textCase"
          :options="cases"
          :model-value="node.textCase"
          :preview="(textCase) => text.previewText(textCase && { textCase })"
          @update:model-value="text.setTextCase"
        />
      </PanelFieldGroup>
      <PanelFieldGroup :label="panels.truncation">
        <AppSelect
          :label="panels.truncation"
          :options="truncations"
          :model-value="node.textTruncation"
          @update:model-value="text.setTruncation"
        />
      </PanelFieldGroup>
    </PanelGrid>

    <PanelFieldGroup v-if="node.textTruncation === 'ENDING'" class="mb-3" :label="panels.maxLines">
      <NumberField
        data-property="max-lines"
        :aria-label="panels.maxLines"
        :model-value="node.maxLines ?? 1"
        :min="1"
        :step="1"
        @update:model-value="text.updateProp('maxLines', Math.max(1, Math.round($event)))"
        @commit="(lines, before) => text.commitProp('maxLines', lines, before)"
      />
    </PanelFieldGroup>
  </div>
</template>
