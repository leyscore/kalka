<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { hasComponentUsage, type ComponentUsage } from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useComponentUsage } from '@/app/project/use'
import ProjectText from '@/components/project/ProjectText.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import { componentUsageSection } from '@/theme/panel/project'

/**
 * How a component is meant to be used: when, what to avoid, what keeps it accessible. Kept in
 * the project's memory and read by agents before they place the component. A variant shares its
 * set's usage.
 */
const { componentId } = defineProps<{ componentId: string }>()

const m = useProjectMessages()
const store = useEditorStore()
const { usage, set } = useComponentUsage(store, () => componentId)
const styles = componentUsageSection()

/** Opened by the + of an empty section, until another component is selected. */
const opened = ref(false)
watch(
  () => componentId,
  () => (opened.value = false)
)
const showing = computed(() => opened.value || hasComponentUsage(usage.value))

const fields = computed(() => [
  { key: 'when' as const, label: m.value.usageWhen, placeholder: m.value.usageWhenPlaceholder },
  { key: 'avoid' as const, label: m.value.usageAvoid, placeholder: m.value.usageAvoidPlaceholder },
  {
    key: 'accessibility' as const,
    label: m.value.usageAccessibility,
    placeholder: m.value.usageAccessibilityPlaceholder
  }
])

function commit(field: keyof ComponentUsage, value: string): void {
  set(field, value)
}
</script>

<template>
  <PanelSection :label="m.usage" :empty="!showing" data-test-id="component-usage">
    <template #actions>
      <IconButton
        v-if="!showing"
        :label="m.usage"
        data-test-id="component-usage-add"
        @click="opened = true"
      >
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </template>
    <template v-if="showing">
      <p :class="styles.hint()">{{ m.usageHint }}</p>
      <label v-for="field in fields" :key="field.key" :class="styles.field()">
        <span :class="styles.label()">{{ field.label }}</span>
        <ProjectText
          :value="usage[field.key]"
          :placeholder="field.placeholder"
          :class="styles.textarea()"
          :data-test-id="`component-usage-${field.key}`"
          @commit="commit(field.key, $event)"
        />
      </label>
    </template>
  </PanelSection>
</template>
