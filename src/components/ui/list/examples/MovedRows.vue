<script setup lang="ts">
import { ref } from 'vue'

import ReorderList from '../ReorderList.vue'

const rows = ref(['Home', 'Products', 'Cart', 'Contact'].map((name) => ({ id: name, name })))

function move(id: string, index: number): void {
  const others = rows.value.filter((row) => row.id !== id)
  rows.value = others.toSpliced(index, 0, { id, name: id })
}
</script>

<template>
  <ReorderList
    v-slot="{ item }"
    :items="rows"
    class="w-80 bg-panel"
    row-class="cursor-grab border-b border-border px-3 py-2 text-xs text-surface"
    @move="move"
  >
    {{ item.name }}
  </ReorderList>
</template>
