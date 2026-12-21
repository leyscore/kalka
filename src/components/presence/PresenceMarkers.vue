<script setup lang="ts">
import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'

import type { PagePresenceEntry } from '@/app/presence/registry'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { presenceMarkers } from '@/theme/collaboration/presence'

/** Who works on a page, small enough for its row; the tooltip names everyone. */
const { entries } = defineProps<{ entries: PagePresenceEntry[] }>()

/** A row has room for this many before "+N". */
const ROOM_FOR = 3

const classes = slotClasses(presenceMarkers())
const everyone = computed(() => entries.map(({ name }) => name).join(', '))
</script>

<template>
  <Tip v-if="entries.length > 0" :label="everyone">
    <span role="img" :aria-label="everyone" data-test-id="presence-markers" :class="classes.root">
      <template v-for="{ id, kind, color } in entries.slice(0, ROOM_FOR)" :key="id">
        <span
          v-if="kind === 'person'"
          :class="classes.person"
          :style="{ background: colorToCSS(color) }"
        />
        <icon-hugeicons-sparkle
          v-else
          :class="classes.agent"
          :style="{ color: colorToCSS(color) }"
        />
      </template>
      <span v-if="entries.length > ROOM_FOR" :class="classes.rest">
        +{{ entries.length - ROOM_FOR }}
      </span>
    </span>
  </Tip>
</template>
