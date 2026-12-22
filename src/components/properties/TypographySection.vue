<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useSharedStyleBinding, useTypography } from '@kalka/vue'

import { loadFont } from '@/app/editor/fonts'
import AppliedStyle from '@/components/properties/styles/AppliedStyle.vue'
import StylePicker from '@/components/properties/styles/StylePicker.vue'
import FontFeatures from '@/components/properties/typography/FontFeatures.vue'
import ParagraphFields from '@/components/properties/typography/ParagraphFields.vue'
import TextAlignment from '@/components/properties/typography/TextAlignment.vue'
import TextFonts from '@/components/properties/typography/TextFonts.vue'
import TextFormatting from '@/components/properties/typography/TextFormatting.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import PropertyBindButton from './component-properties/PropertyBindButton.vue'
import PropertyBoundField from './component-properties/PropertyBoundField.vue'

/** How a text layer is set: its font, paragraphs, alignment and marks. */
const { panels } = useI18n()
const text = useTypography({ fontLoader: { load: loadFont } })
const { node } = text
const style = useSharedStyleBinding('text')
const { styleId } = style
/** The style the text uses, or null; an applied style stands in for the font fields. */
const appliedId = computed(() => (typeof styleId.value === 'string' ? styleId.value : null))
</script>

<template>
  <PanelSection v-if="node" :label="panels.typography">
    <template #actions>
      <StylePicker
        kind="text"
        :current-style-id="appliedId"
        @apply="style.bind"
        @create="style.createStyle"
      />
      <PropertyBindButton field="TEXT" />
    </template>
    <PropertyBoundField field="TEXT" :label="panels.content" />
    <AppliedStyle :binding="style" />

    <TextFonts v-if="styleId === null" :node="node" :text="text" />
    <ParagraphFields :node="node" :text="text" />
    <TextAlignment :node="node" :text="text" />
    <TextFormatting :node="node" :text="text" />
    <FontFeatures :font-features="node.fontFeatures" @change="text.setFontFeature" />
  </PanelSection>
</template>
