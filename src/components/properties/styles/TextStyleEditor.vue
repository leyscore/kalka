<script setup lang="ts">
import { computed } from 'vue'

import { FONT_WEIGHT_NAMES, weightToStyle } from '@kalka/core/text'
import type { SceneNode } from '@kalka/scene-graph'
import { useEditor, useI18n } from '@kalka/vue'

import { loadFont } from '@/app/editor/fonts'
import FontPicker from '@/components/font-picker/FontPicker.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import LetterSpacingField from '@/components/properties/typography/LetterSpacingField.vue'
import LineHeightField from '@/components/properties/typography/LineHeightField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import StyleNameField from './StyleNameField.vue'

/**
 * A text style's properties, as Figma's Edit text style panel shows them. A change is made to the
 * style and every layer that uses it in one undo step; dragging a value shows it on the style only.
 */
const { definition } = defineProps<{ definition: SceneNode }>()
const editor = useEditor()
const { panels } = useI18n()

type Measure = 'fontSize' | 'lineHeight' | 'letterSpacing' | 'paragraphSpacing' | 'paragraphIndent'

const weights = Object.entries(FONT_WEIGHT_NAMES).map(([weight, label]) => ({
  value: Number(weight),
  label
}))
const textCases = computed<Array<{ value: SceneNode['textCase']; label: string }>>(() => [
  { value: 'ORIGINAL', label: panels.value.textCaseOriginal },
  { value: 'UPPER', label: panels.value.textCaseUpper },
  { value: 'LOWER', label: panels.value.textCaseLower },
  { value: 'TITLE', label: panels.value.textCaseTitle }
])

function change(changes: Partial<SceneNode>) {
  editor.updateTextStyle(definition.id, changes)
}

/** What a drag does: each step shows on the style alone, and its end reaches the layers. */
function dragged(measure: Measure) {
  const show = (value: number) => editor.updateNode(definition.id, { [measure]: value })
  return {
    show,
    /** Records from the value the drag started at. */
    record(value: number, previous: number) {
      show(previous)
      change({ [measure]: value })
    }
  }
}
const fontSize = dragged('fontSize')
const lineHeight = dragged('lineHeight')
const letterSpacing = dragged('letterSpacing')
const paragraphSpacing = dragged('paragraphSpacing')
const paragraphIndent = dragged('paragraphIndent')

/** The face is loaded first, so the layers are laid out with it. */
async function setFace(face: Partial<Pick<SceneNode, 'fontFamily' | 'fontWeight'>>) {
  const { fontFamily, fontWeight } = { ...definition, ...face }
  await loadFont(fontFamily, weightToStyle(fontWeight))
  change(face)
}

function setTextCase(value: string) {
  const picked = textCases.value.find((option) => option.value === value)
  if (picked) change({ textCase: picked.value })
}
</script>

<template>
  <div class="flex flex-col gap-3" data-test-id="text-style-editor">
    <StyleNameField :definition="definition" />
    <FontPicker
      :label="panels.fontFamily"
      :model-value="definition.fontFamily"
      @select="setFace({ fontFamily: $event })"
    />
    <PanelGrid :columns="2">
      <PanelFieldGroup :label="panels.fontWeight">
        <AppSelect
          :label="panels.fontWeight"
          :model-value="definition.fontWeight"
          :options="weights"
          @update:model-value="setFace({ fontWeight: Number($event) })"
        />
      </PanelFieldGroup>
      <PanelFieldGroup :label="panels.fontSize">
        <NumberField
          :model-value="definition.fontSize"
          :min="1"
          :max="1000"
          :aria-label="panels.fontSize"
          data-property="text-style-font-size"
          @update:model-value="fontSize.show"
          @commit="fontSize.record"
        />
      </PanelFieldGroup>
    </PanelGrid>
    <PanelGrid :columns="2">
      <PanelFieldGroup :label="panels.lineHeight">
        <LineHeightField
          :node="definition"
          :apply="change"
          @update="lineHeight.show"
          @commit="lineHeight.record"
        />
      </PanelFieldGroup>
      <PanelFieldGroup :label="panels.letterSpacing">
        <LetterSpacingField
          :node="definition"
          :apply="change"
          @update="letterSpacing.show"
          @commit="letterSpacing.record"
        />
      </PanelFieldGroup>
    </PanelGrid>
    <PanelGrid :columns="2">
      <PanelFieldGroup :label="panels.paragraphSpacing">
        <NumberField
          suffix="px"
          :model-value="definition.paragraphSpacing"
          :min="0"
          :aria-label="panels.paragraphSpacing"
          data-property="text-style-paragraph-spacing"
          @update:model-value="paragraphSpacing.show"
          @commit="paragraphSpacing.record"
        >
          <template #icon><icon-hugeicons-paragraph-spacing class="size-3" /></template>
        </NumberField>
      </PanelFieldGroup>
      <PanelFieldGroup :label="panels.paragraphIndent">
        <NumberField
          suffix="px"
          :model-value="definition.paragraphIndent"
          :aria-label="panels.paragraphIndent"
          data-property="text-style-paragraph-indent"
          @update:model-value="paragraphIndent.show"
          @commit="paragraphIndent.record"
        >
          <template #icon><icon-hugeicons-text-indent class="size-3" /></template>
        </NumberField>
      </PanelFieldGroup>
    </PanelGrid>
    <PanelFieldGroup :label="panels.textCase">
      <AppSelect
        :label="panels.textCase"
        :model-value="definition.textCase"
        :options="textCases"
        @update:model-value="setTextCase"
      />
    </PanelFieldGroup>
  </div>
</template>
