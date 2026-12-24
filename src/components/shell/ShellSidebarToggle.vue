<script setup lang="ts">
import { computed } from 'vue'

import { useFileMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { shellSidebar } from '@/theme/shell/sidebar'

/**
 * Folds a sidebar and opens it again, at the top right of every sidebar that folds. Folded to its
 * icons, the sidebar keeps it at the top. Only the wide sidebar folds: a phone's drawer has none.
 */
const { collapsed } = defineProps<{ collapsed: boolean }>()
const emit = defineEmits<{ toggle: [] }>()

const files = useFileMessages()
const ui = computed(() => shellSidebar({ collapsed }))
</script>

<template>
  <IconButton
    side="right"
    :label="collapsed ? files.expandSidebar : files.collapseSidebar"
    :aria-expanded="!collapsed"
    :class="ui.toggle()"
    @click="emit('toggle')"
  >
    <icon-hugeicons-sidebar-left :class="ui.itemIcon()" aria-hidden="true" />
  </IconButton>
</template>
