<script setup lang="ts">
import { vTestId } from '@kalka/vue'

import type { RailTab } from '@/components/editor/panel-rail'
import Tip from '@/components/ui/overlay/Tip.vue'
import { panelRail } from '@/theme/panel/rail'

/** A panel's icon on the rail, named by its tooltip. */
const { tab, active } = defineProps<{ tab: RailTab; active: boolean }>()
const emit = defineEmits<{ choose: [] }>()
const styles = panelRail()
</script>

<template>
  <Tip side="right" :label="tab.label">
    <button
      v-test-id="tab.testId"
      type="button"
      role="tab"
      :aria-label="tab.label"
      :aria-selected="active"
      :data-state="active ? 'active' : 'inactive'"
      :data-active="active || undefined"
      :class="styles.item()"
      @click="emit('choose')"
    >
      <component :is="tab.icon" :class="styles.icon()" />
      <span
        v-if="tab.badge"
        aria-hidden="true"
        :data-severity="tab.badge.severity"
        :class="styles.badge()"
      >
        {{ tab.badge.count > 99 ? '99+' : tab.badge.count }}
      </span>
    </button>
  </Tip>
</template>
