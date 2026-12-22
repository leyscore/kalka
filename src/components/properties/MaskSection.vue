<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useMask } from '@kalka/vue'

import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** What a mask layer reads from its shape: its transparency, its outline or its brightness. */
const mask = useMask()
const { active, maskType } = mask
const { panels } = useI18n()
const types = computed(() => [
  { value: 'ALPHA' as const, label: panels.value.maskTypeAlpha },
  { value: 'VECTOR' as const, label: panels.value.maskTypeVector },
  { value: 'LUMINANCE' as const, label: panels.value.maskTypeLuminance }
])
</script>

<template>
  <PanelSection v-if="active" :label="panels.mask">
    <PanelFieldGroup :label="panels.maskType">
      <AppSelect
        data-property="mask-type"
        :label="panels.maskType"
        :options="types"
        :model-value="maskType"
        @update:model-value="mask.setMaskType"
      />
    </PanelFieldGroup>
  </PanelSection>
</template>
