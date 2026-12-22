<script setup lang="ts">
import { computed, type Component } from 'vue'
import IconBullets from '~icons/hugeicons/left-to-right-list-bullet'
import IconListSpacing from '~icons/hugeicons/left-to-right-list-dash'
import IconNumbers from '~icons/hugeicons/left-to-right-list-number'
import IconParagraph from '~icons/hugeicons/paragraph'
import IconSpacing from '~icons/hugeicons/paragraph-spacing'
import IconIndent from '~icons/hugeicons/text-indent'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, type useTypography } from '@kalka/vue'

import IconSegments from '@/components/properties/fields/IconSegments.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'

import ParagraphNumber from './ParagraphNumber.vue'

/** The space between a text's paragraphs, their first line's indent, and their list. */
const { node, text } = defineProps<{ node: SceneNode; text: ReturnType<typeof useTypography> }>()
const { panels } = useI18n()

const lists = computed(() => [
  { value: 'NONE' as const, label: panels.value.listNone, icon: IconParagraph as Component },
  { value: 'UNORDERED' as const, label: panels.value.bulletedList, icon: IconBullets },
  { value: 'ORDERED' as const, label: panels.value.numberedList, icon: IconNumbers }
])
</script>

<template>
  <PanelGrid class="mb-3" :columns="2">
    <ParagraphNumber
      field="paragraphSpacing"
      data-property="paragraph-spacing"
      :icon="IconSpacing"
      :label="panels.paragraphSpacing"
      :min="0"
      :node="node"
      :text="text"
    />
    <ParagraphNumber
      field="paragraphIndent"
      data-property="paragraph-indent"
      :icon="IconIndent"
      :label="panels.paragraphIndent"
      :node="node"
      :text="text"
    />
  </PanelGrid>
  <PanelGrid class="mb-3" :columns="2">
    <PanelFieldGroup :label="panels.textList">
      <IconSegments
        :tips="false"
        :label="panels.textList"
        :segments="lists"
        :value="text.listType.value"
        @choose="text.setListType"
      />
    </PanelFieldGroup>
    <ParagraphNumber
      field="listSpacing"
      data-property="list-spacing"
      :icon="IconListSpacing"
      :label="panels.listSpacing"
      :min="0"
      :node="node"
      :text="text"
    />
  </PanelGrid>
</template>
